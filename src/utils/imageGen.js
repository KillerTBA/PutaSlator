/**
 * Image generation helper:
 * 1) Tries Perchance MQTT bridge (free, unlimited, uncensored) if an active tab ACKs within 6s.
 * 2) Falls back automatically to Cloudflare Workers AI (@cf/black-forest-labs/flux-1-schnell).
 */

const net = require('net');

const DEFAULT_CF_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const PERCHANCE_BROKERS = ['broker.emqx.io', 'broker.hivemq.com'];
const PERCHANCE_REQ_TOPIC = process.env.PERCHANCE_REQ_TOPIC || '';
const PERCHANCE_RES_TOPIC = process.env.PERCHANCE_RES_TOPIC || '';
const PERCHANCE_TOKEN = process.env.PERCHANCE_TOKEN || '';

const cooldownByUser = new Map();
const COOLDOWN_MS = 12000;

function encodeMqttStr(str) {
    const b = Buffer.from(str, 'utf8');
    const len = Buffer.alloc(2);
    len.writeUInt16BE(b.length, 0);
    return Buffer.concat([len, b]);
}

function encodeVarLen(n) {
    const out = [];
    do {
        let d = n % 128;
        n = Math.floor(n / 128);
        if (n > 0) d |= 128;
        out.push(d);
    } while (n > 0);
    return Buffer.from(out);
}

function mqttPacket(typeFlags, body) {
    return Buffer.concat([Buffer.from([typeFlags]), encodeVarLen(body.length), body]);
}

function mqttConnect(clientId) {
    const vh = Buffer.concat([encodeMqttStr('MQTT'), Buffer.from([4, 2, 0, 60])]);
    return mqttPacket(0x10, Buffer.concat([vh, encodeMqttStr(clientId)]));
}

function mqttSubscribe(pktId, topic) {
    const vh = Buffer.alloc(2);
    vh.writeUInt16BE(pktId, 0);
    return mqttPacket(0x82, Buffer.concat([vh, encodeMqttStr(topic), Buffer.from([0])]));
}

function mqttPublish(topic, msg) {
    return mqttPacket(0x30, Buffer.concat([encodeMqttStr(topic), Buffer.from(msg, 'utf8')]));
}

function generateViaPerchanceBroker(brokerHost, prompt) {
    return new Promise((resolve, reject) => {
        const jobId = `ps_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const payload = JSON.stringify({
            id: jobId,
            prompt,
            model: process.env.PERCHANCE_MODEL || 'sir-image-full',
            resolution: process.env.PERCHANCE_RESOLUTION || '768x768',
            guidanceScale: Number(process.env.PERCHANCE_GUIDANCE_SCALE || 7),
            howMany: 1,
            client: 'putaslator-bot',
            token: PERCHANCE_TOKEN
        });

        const sock = net.createConnection({ host: brokerHost, port: 1883 });
        let rx = Buffer.alloc(0);
        let settled = false;
        let acked = false;
        let imageUrl = null;
        let imageMeta = null;

        const finish = (err, data) => {
            if (settled) return;
            settled = true;
            clearTimeout(connectTimer);
            clearTimeout(ackTimer);
            clearTimeout(totalTimer);
            try { sock.destroy(); } catch { /* ignore */ }
            if (err) reject(err);
            else resolve(data);
        };

        const connectTimer = setTimeout(() => finish(new Error(`MQTT connect timeout (${brokerHost})`)), 4500);
        let ackTimer = null;
        const totalTimer = setTimeout(() => finish(new Error(`Perchance job timeout (${brokerHost})`)), 115000);

        sock.on('connect', () => {
            clearTimeout(connectTimer);
            sock.write(mqttConnect(`ps_${Math.random().toString(36).slice(2, 10)}`));
        });

        sock.on('data', (chunk) => {
            rx = Buffer.concat([rx, chunk]);
            while (rx.length >= 2) {
                const hdr = rx[0];
                let mult = 1;
                let rem = 0;
                let idx = 1;
                let b;
                while (true) {
                    if (idx >= rx.length) return;
                    b = rx[idx++];
                    rem += (b & 127) * mult;
                    if ((b & 128) === 0) break;
                    mult *= 128;
                }
                if (rx.length < idx + rem) return;
                const pktBody = rx.subarray(idx, idx + rem);
                rx = rx.subarray(idx + rem);

                const ptype = hdr >> 4;
                if (ptype === 2) {
                    sock.write(mqttSubscribe(1, PERCHANCE_RES_TOPIC));
                } else if (ptype === 9) {
                    sock.write(mqttPublish(PERCHANCE_REQ_TOPIC, payload));
                    ackTimer = setTimeout(() => {
                        if (!acked) finish(new Error(`No active Perchance bridge ACK on ${brokerHost}`));
                    }, 4000);
                } else if (ptype === 3) {
                    const tlen = pktBody.readUInt16BE(0);
                    const qos = (hdr >> 1) & 3;
                    const offset = 2 + tlen + (qos > 0 ? 2 : 0);
                    const msgStr = pktBody.subarray(offset).toString('utf8');
                    try {
                        const ev = JSON.parse(msgStr);
                        if (ev.id !== jobId) continue;

                        if (ev.type === 'ack') {
                            acked = true;
                            clearTimeout(ackTimer);
                        }
                        const info = (Array.isArray(ev.images) && ev.images[0]) || ev;
                        if (info?.url) {
                            imageUrl = info.url;
                            imageMeta = {
                                model: info.model || imageMeta?.model || 'sir-image-full',
                                width: info.width || imageMeta?.width || null,
                                height: info.height || imageMeta?.height || null,
                                score: info.score ?? imageMeta?.score ?? null,
                                attempts: info.attempts ?? imageMeta?.attempts ?? null
                            };
                        }
                        if (ev.error || ev.ok === false) {
                            finish(new Error(ev.error || ev.message || 'Perchance job error'));
                            return;
                        }
                        if (ev.complete && imageUrl) {
                            finish(null, { url: imageUrl, ...(imageMeta || { model: 'sir-image-full' }) });
                            return;
                        }
                    } catch { /* ignore non-JSON events */ }
                }
            }
        });

        sock.on('error', (err) => finish(err));
    });
}

async function generateViaPerchance(prompt) {
    if (process.env.PERCHANCE_ENABLED === 'false') {
        throw new Error('Perchance bridge disabled');
    }
    if (!PERCHANCE_REQ_TOPIC || !PERCHANCE_RES_TOPIC || !PERCHANCE_TOKEN) {
        throw new Error('Perchance bridge credentials are not configured');
    }

    let lastErr = null;
    for (const host of PERCHANCE_BROKERS) {
        try {
            const { url, model, width, height, score, attempts } = await generateViaPerchanceBroker(host, prompt);
            const imgRes = await fetch(url, { signal: AbortSignal.timeout(15000) });
            if (!imgRes.ok) {
                throw new Error(`Failed downloading Perchance image HTTP ${imgRes.status}`);
            }
            const buffer = Buffer.from(await imgRes.arrayBuffer());
            if (!buffer || buffer.length < 512) {
                throw new Error('Perchance returned empty image');
            }
            return {
                buffer,
                filename: 'putaslator-image.jpg',
                model,
                width,
                height,
                score,
                attempts,
                provider: 'perchance'
            };
        } catch (err) {
            lastErr = err;
            console.warn(`[ImageGen] Perchance (${host}) skipped: ${err.message}`);
        }
    }
    throw lastErr || new Error('Perchance unavailable');
}

async function generateViaCloudflare(prompt, options = {}) {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const model = options.model || process.env.CLOUDFLARE_IMAGE_MODEL || DEFAULT_CF_MODEL;

    if (!token || !accountId) {
        throw new Error('Cloudflare Workers AI credentials are not configured.');
    }

    const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ prompt }),
        signal: AbortSignal.timeout(45000)
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Cloudflare AI HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }

    let buffer;
    if (contentType.includes('application/json')) {
        const data = await res.json();
        const b64 = data?.result?.image;
        if (!b64) {
            throw new Error(data?.errors?.[0]?.message || 'Cloudflare AI returned no image payload.');
        }
        buffer = Buffer.from(b64, 'base64');
    } else {
        buffer = Buffer.from(await res.arrayBuffer());
    }

    if (!buffer || buffer.length < 512) {
        throw new Error('Generated image buffer was empty.');
    }

    return {
        buffer,
        filename: 'putaslator-image.jpg',
        model,
        provider: 'cloudflare'
    };
}

async function generateImageBuffer(prompt, options = {}) {
    const cleanPrompt = String(prompt || '').trim().slice(0, 800);
    if (cleanPrompt.length < 2) {
        throw new Error('Prompt is too short.');
    }

    const userId = options.userId ? String(options.userId) : null;
    if (userId) {
        const last = cooldownByUser.get(userId) || 0;
        const left = COOLDOWN_MS - (Date.now() - last);
        if (left > 0) {
            const err = new Error(`Slow down—wait ${Math.ceil(left / 1000)}s before generating another image.`);
            err.isCooldown = true;
            throw err;
        }
        cooldownByUser.set(userId, Date.now());
    }

    const startedAt = Date.now();
    try {
        const result = await generateViaPerchance(cleanPrompt);
        const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
        const dims = result.width && result.height ? ` ${result.width}x${result.height}` : '';
        const evalTag = result.score !== null && result.score !== undefined ? ` score=${result.score}/10 tries=${result.attempts ?? '?'}` : '';
        console.log(`[ImageGen] ✅ Generated via ${result.provider}/${result.model}${dims}${evalTag} (${elapsed}s, ${result.buffer.length} bytes)`);
        return result;
    } catch (perchanceErr) {
        console.warn(`[ImageGen] Falling back to Cloudflare FLUX (${perchanceErr.message})`);
        const result = await generateViaCloudflare(cleanPrompt, options);
        const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(`[ImageGen] ✅ Generated via ${result.provider}/${result.model} (${elapsed}s, ${result.buffer.length} bytes)`);
        return result;
    }
}

module.exports = {
    generateImageBuffer
};
