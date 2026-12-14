const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const brain = require('../core/brain');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('health')
        .setDescription('🏥 Check bot health status')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        try {
            await interaction.deferReply({ ephemeral: true });

            // Get system info
            const memUsage = process.memoryUsage();
            const heapUsedMB = Math.round(memUsage.heapUsed / 1024 / 1024);
            const heapTotalMB = Math.round(memUsage.heapTotal / 1024 / 1024);
            const uptime = process.uptime();
            const hours = Math.floor(uptime / 3600);
            const mins = Math.floor((uptime % 3600) / 60);
            const ping = interaction.client.ws.ping;
            const guilds = interaction.client.guilds.cache.size;
            const commands = interaction.client.commands?.size || 0;
            const healthSnapshot = brain.getHealthSnapshot ? brain.getHealthSnapshot() : null;
            const recentIssues = healthSnapshot?.recentIssues || [];

            // Determine overall status
            const isHealthy = ping < 500 && heapUsedMB < 500;
            const statusEmoji = isHealthy ? '✅' : '⚠️';
            const statusColor = isHealthy ? '#10b981' : '#f59e0b';

            const embed = new EmbedBuilder()
                .setColor(statusColor)
                .setTitle(`${statusEmoji} Bot Health Status`)
                .setDescription(`**Overall: ${isHealthy ? 'HEALTHY' : 'DEGRADED'}**`)
                .addFields(
                    { name: '✅ Discord', value: `Ping: ${ping}ms`, inline: true },
                    { name: '✅ Servers', value: `${guilds} server(s)`, inline: true },
                    { name: '✅ Commands', value: `${commands} loaded`, inline: true },
                    { name: '✅ Memory', value: `${heapUsedMB}MB / ${heapTotalMB}MB`, inline: true },
                    { name: '✅ Uptime', value: `${hours}h ${mins}m`, inline: true },
                    { name: '✅ Node.js', value: process.version, inline: true },
                    { name: '🧯 Recent Issues', value: `${recentIssues.length}`, inline: true }
                )
                .setFooter({ text: 'PutaSlator Health Check' })
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('[Health] Error:', error);

            if (interaction.deferred) {
                await interaction.editReply({ content: '❌ Health check failed: ' + error.message });
            } else {
                await interaction.reply({ content: '❌ Health check failed', ephemeral: true });
            }
        }
    }
};
