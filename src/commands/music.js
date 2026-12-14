const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { joinVoiceChannel, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const audioPlayerManager = require('../utils/audioPlayerManager');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ffmpegPath = require('ffmpeg-static');
const ytdlpPath = process.platform === 'win32'
    ? path.resolve(__dirname, '../../yt-dlp.exe')
    : 'yt-dlp';
const { isNaturalLanguageQuery, processNaturalQuery } = require('../utils/musicAI');
const { handleCommandError } = require('../utils/errorHandler');
const config = require('../config');
const { createStore } = require('../utils/dataStore');

// ─── Constants ───────────────────────────────────────────────────────────────
const COOKIES_PATH = path.resolve(__dirname, '../../cookies.txt');
const POT_PROVIDER_URL = process.env.POT_PROVIDER_URL || 'http://127.0.0.1:4416';
const JS_RUNTIME = process.env.YTDLP_JS_RUNTIME || 'node';

function getYtdlpArgs() {
    const args = [
        '--no-warnings',
        '--no-check-certificates',
        '--js-runtimes', JS_RUNTIME,
        '--extractor-args', `youtubepot-bgutilhttp:base_url=${POT_PROVIDER_URL}`
    ];
    if (fs.existsSync(COOKIES_PATH)) args.push('--cookies', COOKIES_PATH);
    return args;
}

// Max songs allowed when loading a YT playlist or a saved playlist into the queue at once
const MAX_PLAYLIST_LOAD = 50;

// ─── Stores ──────────────────────────────────────────────────────────────────
// guildSongInfo: in-memory queue per guild
// { guildId -> { songs: [{ title, url, duration, durationSeconds }], currentProcess: ChildProcess|null } }
const guildSongInfo = new Map();

// User-saved playlists: persisted to data/playlists.json
// Structure: { userId: { playlistName: [{ title, url }] } }
const playlistStore = createStore('playlists');

// ─── Slash Command Definition ─────────────────────────────────────────────────
module.exports = {
    data: new SlashCommandBuilder()
        .setName('music')
        .setDescription('Music system')
        // ── Playback subcommands ──────────────────────────────────────────────
        .addSubcommand(sub =>
            sub.setName('play')
                .setDescription('Play a song or YouTube playlist URL')
                .addStringOption(opt =>
                    opt.setName('query').setDescription('YouTube URL, playlist URL, or search term').setRequired(true))
        )
        .addSubcommand(sub => sub.setName('skip').setDescription('Skip the current song'))
        .addSubcommand(sub => sub.setName('stop').setDescription('Stop playback and clear the queue'))
        .addSubcommand(sub => sub.setName('pause').setDescription('Pause playback'))
        .addSubcommand(sub => sub.setName('resume').setDescription('Resume playback'))
        .addSubcommand(sub => sub.setName('queue').setDescription('Show the current queue'))
        .addSubcommand(sub => sub.setName('nowplaying').setDescription('Show the currently playing song'))
        // ── Saved playlist subcommand group ───────────────────────────────────
        .addSubcommandGroup(group =>
            group.setName('playlist')
                .setDescription('Manage your saved playlists')
                .addSubcommand(sub =>
                    sub.setName('create')
                        .setDescription('Create a new empty saved playlist')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('add')
                        .setDescription('Add a song (or YouTube playlist) to a saved playlist')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                        .addStringOption(opt =>
                            opt.setName('song').setDescription('YouTube URL, playlist URL, or search term').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('remove')
                        .setDescription('Remove a song from a saved playlist by position')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                        .addIntegerOption(opt =>
                            opt.setName('position').setDescription('Song number (from /music playlist view)').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('load')
                        .setDescription('Queue all songs from a saved playlist')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('list')
                        .setDescription('List all your saved playlists')
                )
                .addSubcommand(sub =>
                    sub.setName('view')
                        .setDescription('View songs in a saved playlist')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('delete')
                        .setDescription('Delete a saved playlist')
                        .addStringOption(opt =>
                            opt.setName('name').setDescription('Playlist name').setRequired(true))
                )
        ),

    // ─── Main handler ────────────────────────────────────────────────────────
    execute: async (interaction) => {
        const guildId = interaction.guild.id;
        const userId = interaction.user.id;

        // Determine which subcommand (or subcommand group + subcommand) was used
        const group = interaction.options.getSubcommandGroup(false); // null if not in a group
        const sub = interaction.options.getSubcommand();

        // ── PLAYLIST management (no voice required) ───────────────────────────
        if (group === 'playlist') {
            return handlePlaylistCommand(interaction, sub, userId);
        }

        // ── PLAYBACK commands (require voice) ─────────────────────────────────
        const state = audioPlayerManager.getGuildState(guildId);
        const memberVoiceChannel = interaction.member?.voice?.channel;

        if (!memberVoiceChannel) {
            return interaction.reply({ content: 'Join a VC first.', ephemeral: true });
        }

        // Ensure bot is in the same VC as the user
        try {
            if (state.connection && state.connection.joinConfig?.channelId !== memberVoiceChannel.id) {
                state.connection.destroy();
                state.connection = null;
            }
            if (!state.connection) {
                state.connection = joinVoiceChannel({
                    channelId: memberVoiceChannel.id,
                    guildId,
                    adapterCreator: interaction.guild.voiceAdapterCreator,
                    selfDeaf: false,
                    selfMute: false
                });
                await entersState(state.connection, VoiceConnectionStatus.Ready, 15000);
            }
            state.connection.subscribe(state.musicPlayer);
        } catch (err) {
            console.error('[Music] Voice connect failed:', err.message);
            return interaction.reply({ content: 'Failed to connect to voice channel.', ephemeral: true });
        }

        if (!guildSongInfo.has(guildId)) {
            guildSongInfo.set(guildId, { songs: [], currentProcess: null });
        }
        const songInfo = guildSongInfo.get(guildId);

        // ── PLAY ──────────────────────────────────────────────────────────────
        if (sub === 'play') {
            let query = interaction.options.getString('query');
            await interaction.deferReply();

            // On Windows, check the local .exe exists; on Linux, trust PATH
            if (process.platform === 'win32' && !fs.existsSync(ytdlpPath)) {
                return interaction.editReply('yt-dlp.exe not found. Music cannot start.');
            }

            // Detect YouTube playlist URL
            if (isYouTubePlaylistUrl(query)) {
                return handlePlaylistQueue(interaction, guildId, state, songInfo, query);
            }

            // AI natural language handling
            if (isNaturalLanguageQuery(query)) {
                const result = await processNaturalQuery(query);
                if (result.processed) {
                    await interaction.editReply({ content: `🧠 *"${query}"* → Searching: **${result.query}**...` });
                    query = result.query;
                }
            }

            try {
                const info = await getVideoInfo(query);
                if (!info) {
                    return interaction.editReply({
                        embeds: [new EmbedBuilder()
                            .setColor('#ef4444')
                            .setTitle('❌ Song not found')
                            .setDescription(`Couldn't find anything for "${query}".`)
                            .addFields({ name: '💡 Try', value: '• Add artist name\n• Check spelling\n• Use a direct URL' })
                            .setFooter({ text: '🧠 PutaSlator Music' })]
                    });
                }

                const maxMins = config.music.maxDurationMinutes;
                if (info.durationSeconds > maxMins * 60) {
                    return interaction.editReply({
                        embeds: [new EmbedBuilder()
                            .setColor(config.colors.warning)
                            .setTitle('⏱️ Too Long!')
                            .setDescription(`**${info.title}**\nDuration: ${info.duration}`)
                            .addFields({ name: '❌ Rejected', value: `Videos over ${maxMins} minutes are not allowed.` })
                            .setFooter({ text: '🧠 PutaSlator Music' })]
                    });
                }

                if (!isValidUrl(info.url)) {
                    return interaction.editReply('❌ Invalid URL returned by search. Try a different query.');
                }

                songInfo.songs.push(info);
                if (songInfo.songs.length === 1) {
                    playSongWithManager(guildId, state, songInfo, interaction.channel);
                    return interaction.editReply({
                        embeds: [new EmbedBuilder()
                            .setColor('#10b981')
                            .setTitle('▶️ Playing')
                            .setDescription(`**${info.title}**\nDuration: ${info.duration}`)
                            .setURL(info.url)]
                    });
                } else {
                    return interaction.editReply(`✅ Added to queue: **${info.title}** (position ${songInfo.songs.length})`);
                }
            } catch (err) {
                console.error('[Music] Error:', err);
                return interaction.editReply(`❌ Error: ${err.message}`);
            }
        }

        // ── SKIP ──────────────────────────────────────────────────────────────
        if (sub === 'skip') {
            if (!songInfo.songs.length) return interaction.reply({ content: '❌ Nothing playing.', ephemeral: true });
            if (songInfo.currentProcess) { songInfo.currentProcess.kill(); songInfo.currentProcess = null; }
            state.mixer.clearMusic();
            return interaction.reply('⏭️ Skipped!');
        }

        // ── STOP ──────────────────────────────────────────────────────────────
        if (sub === 'stop') {
            songInfo.songs = [];
            if (songInfo.currentProcess) { songInfo.currentProcess.kill(); songInfo.currentProcess = null; }
            state.mixer.clearMusic();
            return interaction.reply('🛑 Stopped and cleared queue.');
        }

        // ── PAUSE ─────────────────────────────────────────────────────────────
        if (sub === 'pause') {
            state.musicPlayer.pause();
            return interaction.reply('⏸️ Paused.');
        }

        // ── RESUME ────────────────────────────────────────────────────────────
        if (sub === 'resume') {
            state.musicPlayer.unpause();
            return interaction.reply('▶️ Resumed.');
        }

        // ── QUEUE ─────────────────────────────────────────────────────────────
        if (sub === 'queue') {
            if (!songInfo.songs.length) return interaction.reply({ content: '❌ Queue is empty.', ephemeral: true });
            const list = songInfo.songs.slice(0, 15).map((s, i) => `${i + 1}. ${s.title} (${s.duration || '?'})`).join('\n');
            const embed = new EmbedBuilder()
                .setColor('#3b82f6')
                .setTitle('🎶 Queue')
                .setDescription(list)
                .setFooter({ text: `${songInfo.songs.length} song(s) total` });
            return interaction.reply({ embeds: [embed] });
        }

        // ── NOW PLAYING ───────────────────────────────────────────────────────
        if (sub === 'nowplaying') {
            if (!songInfo.songs.length) return interaction.reply({ content: '❌ Nothing playing.', ephemeral: true });
            const song = songInfo.songs[0];
            const embed = new EmbedBuilder()
                .setColor('#10b981')
                .setTitle('🎵 Now Playing')
                .setDescription(`**${song.title}**`)
                .addFields({ name: 'Duration', value: song.duration || '?', inline: true })
                .setURL(song.url);
            return interaction.reply({ embeds: [embed] });
        }
    }
};

// ─── YouTube playlist URL detection ──────────────────────────────────────────
function isYouTubePlaylistUrl(query) {
    try {
        const url = new URL(query);
        return (url.hostname.includes('youtube.com') || url.hostname.includes('youtu.be'))
            && url.searchParams.has('list');
    } catch {
        return false;
    }
}

// ─── Queue an entire YouTube playlist into the guild queue ───────────────────
async function handlePlaylistQueue(interaction, guildId, state, songInfo, playlistUrl) {
    await interaction.editReply({ content: '📋 Fetching playlist info...' });

    let entries;
    try {
        entries = await getPlaylistEntries(playlistUrl);
    } catch (err) {
        console.error('[Music] Playlist fetch error:', err.message);
        return interaction.editReply(`❌ Failed to fetch playlist: ${err.message}`);
    }

    if (!entries || entries.length === 0) {
        return interaction.editReply('❌ Playlist is empty or private.');
    }

    const capped = entries.slice(0, MAX_PLAYLIST_LOAD);
    const wasEmpty = songInfo.songs.length === 0;

    for (const entry of capped) {
        songInfo.songs.push(entry);
    }

    const embed = new EmbedBuilder()
        .setColor('#10b981')
        .setTitle('📋 Playlist Queued')
        .setDescription(capped.slice(0, 10).map((s, i) => `${i + 1}. ${s.title}`).join('\n') +
            (capped.length > 10 ? `\n...and ${capped.length - 10} more` : ''))
        .setFooter({ text: `${capped.length} songs added${entries.length > MAX_PLAYLIST_LOAD ? ` (capped at ${MAX_PLAYLIST_LOAD})` : ''}` });

    if (wasEmpty) {
        playSongWithManager(guildId, state, songInfo, interaction.channel);
        embed.setTitle('▶️ Playing Playlist');
    }

    return interaction.editReply({ content: '', embeds: [embed] });
}

// ─── Saved playlist command handler ──────────────────────────────────────────
async function handlePlaylistCommand(interaction, sub, userId) {
    const userData = playlistStore.get(userId) || {};

    if (sub === 'list') {
        const names = Object.keys(userData);
        if (names.length === 0) {
            return interaction.reply({ content: "You don't have any saved playlists. Use `/music playlist create` to make one.", ephemeral: true });
        }
        const lines = names.map(n => `• **${n}** — ${userData[n].length} song(s)`).join('\n');
        const embed = new EmbedBuilder()
            .setColor('#3b82f6')
            .setTitle(`📋 ${interaction.user.username}'s Playlists`)
            .setDescription(lines);
        return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'create') {
        const name = interaction.options.getString('name').toLowerCase().trim();
        if (userData[name]) {
            return interaction.reply({ content: `❌ Playlist **${name}** already exists.`, ephemeral: true });
        }
        if (Object.keys(userData).length >= 20) {
            return interaction.reply({ content: '❌ You can have a maximum of 20 saved playlists.', ephemeral: true });
        }
        userData[name] = [];
        playlistStore.set(userId, userData);
        return interaction.reply({ content: `✅ Created playlist **${name}**.`, ephemeral: true });
    }

    if (sub === 'delete') {
        const name = interaction.options.getString('name').toLowerCase().trim();
        if (!userData[name]) {
            return interaction.reply({ content: `❌ No playlist named **${name}**.`, ephemeral: true });
        }
        delete userData[name];
        playlistStore.set(userId, userData);
        return interaction.reply({ content: `🗑️ Deleted playlist **${name}**.`, ephemeral: true });
    }

    if (sub === 'view') {
        const name = interaction.options.getString('name').toLowerCase().trim();
        if (!userData[name]) {
            return interaction.reply({ content: `❌ No playlist named **${name}**.`, ephemeral: true });
        }
        const songs = userData[name];
        if (songs.length === 0) {
            return interaction.reply({ content: `Playlist **${name}** is empty. Use \`/music playlist add\` to add songs.`, ephemeral: true });
        }
        const list = songs.slice(0, 25).map((s, i) => `${i + 1}. ${s.title}`).join('\n');
        const embed = new EmbedBuilder()
            .setColor('#8b5cf6')
            .setTitle(`📋 ${name}`)
            .setDescription(list)
            .setFooter({ text: `${songs.length} song(s)${songs.length > 25 ? ' (showing first 25)' : ''}` });
        return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'add') {
        const name = interaction.options.getString('name').toLowerCase().trim();
        const songQuery = interaction.options.getString('song');

        if (!userData[name]) {
            return interaction.reply({ content: `❌ No playlist named **${name}**. Create it first with \`/music playlist create\`.`, ephemeral: true });
        }
        if (userData[name].length >= 200) {
            return interaction.reply({ content: '❌ A playlist can hold a maximum of 200 songs.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });

        // If it's a YT playlist URL, add all tracks (up to 50)
        if (isYouTubePlaylistUrl(songQuery)) {
            let entries;
            try {
                entries = await getPlaylistEntries(songQuery);
            } catch (err) {
                return interaction.editReply(`❌ Failed to fetch playlist: ${err.message}`);
            }
            if (!entries || entries.length === 0) {
                return interaction.editReply('❌ Playlist is empty or private.');
            }
            const remaining = 200 - userData[name].length;
            const toAdd = entries.slice(0, Math.min(MAX_PLAYLIST_LOAD, remaining));
            for (const entry of toAdd) {
                userData[name].push({ title: entry.title, url: entry.url });
            }
            playlistStore.set(userId, userData);
            return interaction.editReply(`✅ Added ${toAdd.length} songs from playlist to **${name}**${entries.length > toAdd.length ? ` (capped at ${toAdd.length})` : ''}.`);
        }

        // Single song
        try {
            const info = await getVideoInfo(songQuery);
            if (!info) return interaction.editReply(`❌ Couldn't find "${songQuery}".`);
            userData[name].push({ title: info.title, url: info.url });
            playlistStore.set(userId, userData);
            return interaction.editReply(`✅ Added **${info.title}** to **${name}** (${userData[name].length} songs total).`);
        } catch (err) {
            return interaction.editReply(`❌ Error: ${err.message}`);
        }
    }

    if (sub === 'remove') {
        const name = interaction.options.getString('name').toLowerCase().trim();
        const pos = interaction.options.getInteger('position') - 1;

        if (!userData[name]) {
            return interaction.reply({ content: `❌ No playlist named **${name}**.`, ephemeral: true });
        }
        if (pos < 0 || pos >= userData[name].length) {
            return interaction.reply({ content: `❌ Invalid position. Playlist has ${userData[name].length} songs.`, ephemeral: true });
        }
        const removed = userData[name].splice(pos, 1)[0];
        playlistStore.set(userId, userData);
        return interaction.reply({ content: `🗑️ Removed **${removed.title}** from **${name}**.`, ephemeral: true });
    }

    if (sub === 'load') {
        const name = interaction.options.getString('name').toLowerCase().trim();

        if (!userData[name]) {
            return interaction.reply({ content: `❌ No playlist named **${name}**.`, ephemeral: true });
        }
        const songs = userData[name];
        if (songs.length === 0) {
            return interaction.reply({ content: `Playlist **${name}** is empty.`, ephemeral: true });
        }

        // For load, user must be in a VC — check
        const memberVoiceChannel = interaction.member?.voice?.channel;
        if (!memberVoiceChannel) {
            return interaction.reply({ content: 'Join a VC first.', ephemeral: true });
        }

        await interaction.deferReply();

        const guildId = interaction.guild.id;
        const state = audioPlayerManager.getGuildState(guildId);

        // Connect to VC
        try {
            if (state.connection && state.connection.joinConfig?.channelId !== memberVoiceChannel.id) {
                state.connection.destroy();
                state.connection = null;
            }
            if (!state.connection) {
                state.connection = joinVoiceChannel({
                    channelId: memberVoiceChannel.id,
                    guildId,
                    adapterCreator: interaction.guild.voiceAdapterCreator,
                    selfDeaf: false,
                    selfMute: false
                });
                await entersState(state.connection, VoiceConnectionStatus.Ready, 15000);
            }
            state.connection.subscribe(state.musicPlayer);
        } catch (err) {
            return interaction.editReply('❌ Failed to connect to voice channel.');
        }

        if (!guildSongInfo.has(guildId)) {
            guildSongInfo.set(guildId, { songs: [], currentProcess: null });
        }
        const songInfo = guildSongInfo.get(guildId);
        const wasEmpty = songInfo.songs.length === 0;
        const toLoad = songs.slice(0, MAX_PLAYLIST_LOAD);

        for (const s of toLoad) {
            songInfo.songs.push({
                title: s.title,
                url: s.url,
                duration: s.duration || '?',
                durationSeconds: s.durationSeconds || 0
            });
        }

        const embed = new EmbedBuilder()
            .setColor('#10b981')
            .setTitle(wasEmpty ? `▶️ Playing: ${name}` : `📋 Queued: ${name}`)
            .setDescription(toLoad.slice(0, 10).map((s, i) => `${i + 1}. ${s.title}`).join('\n') +
                (toLoad.length > 10 ? `\n...and ${toLoad.length - 10} more` : ''))
            .setFooter({ text: `${toLoad.length} songs loaded${songs.length > MAX_PLAYLIST_LOAD ? ` (capped at ${MAX_PLAYLIST_LOAD})` : ''}` });

        if (wasEmpty) {
            playSongWithManager(guildId, state, songInfo, interaction.channel);
        }

        return interaction.editReply({ embeds: [embed] });
    }
}

// ─── yt-dlp helpers ──────────────────────────────────────────────────────────

/**
 * Get info for a single video (by URL or search term).
 */
function getVideoInfo(query) {
    return new Promise((resolve, reject) => {
        const searchQuery = query.startsWith('http') ? query : `ytsearch1:${query}`;
        const ytdlp = spawn(ytdlpPath, [
            '--dump-json',
            '--default-search', 'ytsearch',
            '--no-playlist',
            ...getYtdlpArgs(),
            searchQuery
        ]);

        let data = '';
        let error = '';
        ytdlp.stdout.on('data', chunk => data += chunk);
        ytdlp.stderr.on('data', chunk => error += chunk);
        ytdlp.on('close', code => {
            if (code !== 0 || !data) {
                if (error) console.error('[yt-dlp] Search error:', error.trim());
                return resolve(null);
            }
            try {
                const json = JSON.parse(data.trim().split('\n')[0]); // take first JSON line
                let url = json.webpage_url || json.url;
                if (url && !/^https?:\/\//i.test(url)) {
                    url = json.id ? `https://www.youtube.com/watch?v=${json.id}` : null;
                }
                if (!url) return resolve(null);
                resolve({
                    title: json.title || 'Unknown',
                    url,
                    duration: formatDuration(json.duration || 0),
                    durationSeconds: json.duration || 0
                });
            } catch (e) {
                console.error('[yt-dlp] Parse error:', e);
                resolve(null);
            }
        });
    });
}

/**
 * Get all entries from a YouTube playlist URL using --flat-playlist.
 * Returns array of { title, url, duration, durationSeconds }
 */
function getPlaylistEntries(playlistUrl) {
    return new Promise((resolve, reject) => {
        const ytdlp = spawn(ytdlpPath, [
            '--flat-playlist',
            '--dump-json',
            ...getYtdlpArgs(),
            playlistUrl
        ]);

        let data = '';
        let error = '';
        ytdlp.stdout.on('data', chunk => data += chunk);
        ytdlp.stderr.on('data', chunk => error += chunk);
        ytdlp.on('close', code => {
            if (code !== 0 && !data) {
                return reject(new Error(error.trim() || `yt-dlp exit ${code}`));
            }
            try {
                const lines = data.trim().split('\n').filter(Boolean);
                const entries = lines.map(line => {
                    try {
                        const json = JSON.parse(line);
                        const videoId = json.id || json.url;
                        const url = json.webpage_url ||
                            (videoId && !videoId.startsWith('http') ? `https://www.youtube.com/watch?v=${videoId}` : videoId);
                        return {
                            title: json.title || json.url || 'Unknown',
                            url: url || '',
                            duration: formatDuration(json.duration || 0),
                            durationSeconds: json.duration || 0
                        };
                    } catch {
                        return null;
                    }
                }).filter(e => e && e.url && isValidUrl(e.url));
                resolve(entries);
            } catch (e) {
                reject(e);
            }
        });
    });
}

// ─── Playback engine (unchanged from original) ────────────────────────────────
async function playSongWithManager(guildId, state, songInfo, channel, retryCount = 0) {
    const song = songInfo.songs[0];
    if (!song) return;

    console.log(`[Music] Streaming: ${song.title} (attempt ${retryCount + 1})`);

    state.mixer.removeAllListeners('musicIdle');
    state.mixer.once('musicIdle', () => {
        console.log('[Music] Song finished. Playing next...');
        songInfo.songs.shift();
        if (songInfo.songs.length > 0) {
            playSongWithManager(guildId, state, songInfo, channel);
        } else {
            console.log('[Music] Queue finished.');
            state.isMusicPlaying = false;
        }
    });

    try {
        const ytdlp = spawn(ytdlpPath, [
            '-f', 'bestaudio/best',
            '-o', '-',
            '--no-playlist',
            ...getYtdlpArgs(),
            song.url
        ]);

        const ffmpeg = spawn(ffmpegPath, [
            '-i', 'pipe:0',
            '-analyzeduration', '0',
            '-loglevel', 'warning',
            '-acodec', 'pcm_s16le',
            '-f', 's16le',
            '-ar', '48000',
            '-ac', '2',
            'pipe:1'
        ]);

        ytdlp.stdout.pipe(ffmpeg.stdin);

        let ytdlpErr = '';
        ytdlp.stderr.on('data', d => ytdlpErr += d.toString());
        ytdlp.on('close', code => {
            console.log(`[yt-dlp] Exit code: ${code}`);
            if (code !== 0) {
                if (ytdlpErr.trim()) console.log('[yt-dlp] Error:', ytdlpErr.trim());
                if (retryCount < 2) {
                    console.log('[Music] Retrying...');
                    state.mixer.removeAllListeners('musicIdle');
                    setTimeout(() => playSongWithManager(guildId, state, songInfo, channel, retryCount + 1), 1000);
                } else {
                    channel.send(`❌ Failed to play: **${song.title}**`);
                    songInfo.songs.shift();
                    if (songInfo.songs.length > 0) playSongWithManager(guildId, state, songInfo, channel);
                    else state.isMusicPlaying = false;
                }
            }
        });

        ffmpeg.on('error', err => console.error('[FFmpeg] Error:', err.message));

        songInfo.currentProcess = ytdlp;
        state.mixer.setMusicStream(ffmpeg.stdout);

        if (!state.connection.state.subscription || state.connection.state.subscription.player !== state.musicPlayer) {
            state.connection.subscribe(state.musicPlayer);
        }

        state.isMusicPlaying = true;
        console.log(`[Music] Playing: ${song.title}`);
    } catch (err) {
        console.error('[Music] Stream error:', err.message);
        state.mixer.removeAllListeners('musicIdle');
        if (retryCount < 2) {
            setTimeout(() => playSongWithManager(guildId, state, songInfo, channel, retryCount + 1), 1000);
        } else {
            channel.send(`❌ Failed to play: **${song.title}**`);
            songInfo.songs.shift();
            if (songInfo.songs.length > 0) playSongWithManager(guildId, state, songInfo, channel);
        }
    }
}

// ─── Utils ────────────────────────────────────────────────────────────────────
function formatDuration(seconds) {
    if (!seconds) return '?:??';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isValidUrl(value) {
    if (!value) return false;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}
