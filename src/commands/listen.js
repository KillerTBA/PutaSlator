const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getVoiceConnection, joinVoiceChannel, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const {
    startListening,
    stopListening,
    getListenConfig,
    setListenConfig,
    setListenTarget,
    removeListenTarget
} = require('../utils/voiceReceiver');

const STT_HEALTH_URL = (process.env.STT_URL || 'http://127.0.0.1:8765/transcribe').replace(/\/transcribe$/, '/health');

const DIRECTION_SPECS = {
    'es-en': { sttLang: 'es', targetLangs: ['EN-US'], color: '#ec4899', flag: '🇲🇽', label: 'Spanish → English' },
    'en-es': { sttLang: 'en', targetLangs: ['ES'], color: '#3b82f6', flag: '🇺🇸', label: 'English → Spanish' },
    'ar-en-es': { sttLang: 'ar', targetLangs: ['EN-US', 'ES'], color: '#10b981', flag: '🇸🇦', label: 'Arabic → English + Spanish' },
    'ar-en': { sttLang: 'ar', targetLangs: ['EN-US'], color: '#10b981', flag: '🇸🇦', label: 'Arabic → English' },
    'ar-es': { sttLang: 'ar', targetLangs: ['ES'], color: '#10b981', flag: '🇸🇦', label: 'Arabic → Spanish' }
};

async function checkSttHealth() {
    try {
        const res = await fetch(STT_HEALTH_URL, { signal: AbortSignal.timeout(2500) });
        if (!res.ok) return `HTTP ${res.status}`;
        const data = await res.json();
        return `Online (${data.model}, ${data.device}/${data.compute_type})`;
    } catch (err) {
        return `Offline (${err.message})`;
    }
}

async function ensureListeningConnection(guild, textChannel) {
    const conn = getVoiceConnection(guild.id);
    if (!conn) return null;

    if (conn.joinConfig?.selfDeaf) {
        const channelId = conn.joinConfig.channelId;
        conn.destroy();
        const fresh = joinVoiceChannel({
            channelId,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: false,
            selfMute: false
        });
        await entersState(fresh, VoiceConnectionStatus.Ready, 15000);
        startListening(fresh, guild, textChannel);
        return fresh;
    }

    startListening(conn, guild, textChannel);
    return conn;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('listen')
        .setDescription('Configure voice transcription + DeepL translation targets')
        .addSubcommand((sub) =>
            sub
                .setName('status')
                .setDescription('Show watched users, output channel, and STT tunnel status')
        )
        .addSubcommand((sub) =>
            sub
                .setName('add')
                .setDescription('Add or update a user to transcribe and translate')
                .addUserOption((opt) =>
                    opt.setName('user').setDescription('User to transcribe').setRequired(true)
                )
                .addStringOption((opt) =>
                    opt
                        .setName('direction')
                        .setDescription('Translation direction')
                        .addChoices(
                            { name: 'Spanish → English', value: 'es-en' },
                            { name: 'English → Spanish', value: 'en-es' },
                            { name: 'Arabic → English + Spanish', value: 'ar-en-es' },
                            { name: 'Arabic → English', value: 'ar-en' },
                            { name: 'Arabic → Spanish', value: 'ar-es' }
                        )
                        .setRequired(false)
                )
                .addChannelOption((opt) =>
                    opt.setName('channel').setDescription('Text channel to post translations in').setRequired(false)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('remove')
                .setDescription('Stop transcribing a specific user')
                .addUserOption((opt) =>
                    opt.setName('user').setDescription('User to stop listening to').setRequired(true)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('channel')
                .setDescription('Set the text channel where voice translations are posted')
                .addChannelOption((opt) =>
                    opt.setName('channel').setDescription('Output text channel').setRequired(true)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('on')
                .setDescription('Enable voice transcription')
        )
        .addSubcommand((sub) =>
            sub
                .setName('off')
                .setDescription('Pause voice transcription')
        ),

    async execute(interaction) {
        if (!interaction.guild) {
            return interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
        }

        const guildId = interaction.guild.id;
        const sub = interaction.options.getSubcommand();

        if (sub === 'status') {
            const cfg = getListenConfig(guildId);
            const sttStatus = await checkSttHealth();
            const conn = getVoiceConnection(guildId);
            const vcText = conn
                ? `<#${conn.joinConfig.channelId}> (selfDeaf: ${Boolean(conn.joinConfig.selfDeaf)})`
                : 'Not in a voice channel';

            const targetsList = Object.values(cfg.targets);
            const targetsText = targetsList.length > 0
                ? targetsList
                    .map((t) => `${t.flag} <@${t.userId}> (\`${t.sttLang.toUpperCase()} → ${(t.targetLangs || []).join(' + ')}\`)`)
                    .join('\n')
                : 'None';

            const embed = new EmbedBuilder()
                .setColor(cfg.enabled ? '#10b981' : '#f59e0b')
                .setTitle('🎙️ Voice Listener Status')
                .addFields(
                    { name: 'Enabled', value: cfg.enabled ? 'Yes' : 'No', inline: true },
                    { name: 'Output Channel', value: cfg.textChannelId ? `<#${cfg.textChannelId}>` : 'VC text chat / `/join` channel', inline: true },
                    { name: 'Watched Users', value: targetsText, inline: false },
                    { name: 'Voice Connection', value: vcText, inline: false },
                    { name: 'GTX 1080 STT Worker', value: sttStatus, inline: false }
                );
            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (sub === 'add') {
            const targetUser = interaction.options.getUser('user', true);
            const direction = interaction.options.getString('direction') || 'es-en';
            const targetChannel = interaction.options.getChannel('channel');
            const spec = DIRECTION_SPECS[direction] || DIRECTION_SPECS['es-en'];

            if (targetChannel) {
                setListenConfig(guildId, { textChannelId: targetChannel.id });
            }
            setListenTarget(guildId, targetUser.id, spec);
            stopListening(guildId);
            await ensureListeningConnection(interaction.guild, targetChannel || interaction.channel);

            return interaction.reply({
                content: `🎙️ Listening to <@${targetUser.id}> (${spec.label}).`,
                ephemeral: true
            });
        }

        if (sub === 'remove') {
            const targetUser = interaction.options.getUser('user', true);
            removeListenTarget(guildId, targetUser.id);
            stopListening(guildId);
            await ensureListeningConnection(interaction.guild, interaction.channel);
            return interaction.reply({
                content: `🔇 Removed <@${targetUser.id}> from voice listener.`,
                ephemeral: true
            });
        }

        if (sub === 'channel') {
            const targetChannel = interaction.options.getChannel('channel', true);
            setListenConfig(guildId, { textChannelId: targetChannel.id });
            return interaction.reply({
                content: `💬 Voice translations will now post in <#${targetChannel.id}>.`,
                ephemeral: true
            });
        }

        if (sub === 'on') {
            const updated = setListenConfig(guildId, { enabled: true });
            await ensureListeningConnection(interaction.guild, interaction.channel);
            const count = Object.keys(updated.targets).length;
            return interaction.reply({
                content: `🎙️ Voice listener enabled (${count} watched user(s)).`,
                ephemeral: true
            });
        }

        if (sub === 'off') {
            setListenConfig(guildId, { enabled: false });
            stopListening(guildId);
            return interaction.reply({
                content: '🔇 Voice listener paused.',
                ephemeral: true
            });
        }
    }
};
