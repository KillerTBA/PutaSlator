const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('setup')
		.setDescription('Sets up the PutaSlator role for the bot.')
		.setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
	async execute(interaction) {
		if (!interaction.guild) {
			return interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
		}

		const guild = interaction.guild;
		const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
		if (!botMember) {
			return interaction.editReply({ content: 'Failed to load bot member. Try again.' });
		}

		await interaction.deferReply({ ephemeral: true });

		try {
			let role = guild.roles.cache.find(r => r.name === 'PutaSlator');

			if (!role) {
				role = await guild.roles.create({
					name: 'PutaSlator',
					color: '#9b59b6', // Purple color
					reason: 'Role for PutaSlator bot',
					hoist: true, // Display separately
					permissions: [PermissionFlagsBits.Administrator], // Give full rights
				});
				console.log('Created PutaSlator role');
			} else {
				// Update existing role to have Admin permissions if it doesn't
				if (!role.permissions.has(PermissionFlagsBits.Administrator)) {
					await role.setPermissions([PermissionFlagsBits.Administrator]);
					console.log('Updated PutaSlator role permissions');
				}
			}

			// Ensure bot has the role
			if (!botMember.roles.cache.has(role.id)) {
				await botMember.roles.add(role);
				console.log('Added role to bot');
			}

			// Remove role from everyone else (Exclusive!)
			// Fetch all members with the role
			// Note: guild.roles.cache.get(role.id).members is a collection of members
			const membersWithRole = role.members;
			for (const [memberId, member] of membersWithRole) {
				if (memberId !== botMember.id) {
					await member.roles.remove(role);
					console.log(`Removed role from ${member.user.tag}`);
				}
			}

			await interaction.editReply({ content: '✅ PutaSlator role has been set up and is now exclusive to the bot!' });

		} catch (error) {
			console.error(error);
			await interaction.editReply({ content: 'Failed to set up the role. Check my permissions!' });
		}
	},
};
