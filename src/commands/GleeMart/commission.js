import { SlashCommandBuilder } from 'discord.js';
import { pgDb } from '../../utils/postgresDatabase.js';
import { handle } from '../../services/gleemart/commissions.js';

const staff = (o) => o.setName('staff').setDescription('Staff member');
const page = (o) => o.setName('page').setDescription('Page number').setMinValue(1).setMaxValue(1000000);
const field =
  (name, desc, max = 12) =>
  (o) =>
    o.setName(name).setDescription(desc).setRequired(true).setMaxLength(max);
const ref = field('reference', 'Unique order or ride reference', 64);

export default {
  data: new SlashCommandBuilder()
    .setName('commission')
    .setDescription('Staff commission accounting')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Owner • configure private logs and retry pending updates')
        .addRoleOption((o) =>
          o.setName('role').setDescription('Staff role (defaults to saved role or ticket staff role)'),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('record')
        .setDescription('Record a completed, authorized transaction')
        .addStringOption((o) =>
          field(
            'service',
            'Service',
          )(o).setChoices({ name: 'Uber Eats', value: 'uber' }, { name: 'Lyft', value: 'lyft' }),
        )
        .addStringOption(ref)
        .addStringOption(field('original', 'Original USD total before discount'))
        .addStringOption(field('customer', 'Discounted USD total'))
        .addUserOption(staff),
    )
    .addSubcommand((s) => s.setName('balance').setDescription('Your outstanding fees'))
    .addSubcommand((s) =>
      s
        .setName('staff')
        .setDescription('Owner • check one staff balance')
        .addUserOption((o) => staff(o).setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('leaderboard').setDescription('Owner • balances highest first').addIntegerOption(page),
    )
    .addSubcommand((s) =>
      s
        .setName('history')
        .setDescription('Personal history or owner audit')
        .addUserOption(staff)
        .addIntegerOption(page),
    )
    .addSubcommand((s) => s.setName('summary').setDescription('Owner • outstanding and collected amounts'))
    .addSubcommand((s) =>
      s
        .setName('adjust')
        .setDescription('Owner • correct a fee by signed USD amount')
        .addStringOption(ref)
        .addStringOption(field('delta', 'Example -1.50 to reduce or 1.50 to increase'))
        .addStringOption(field('reason', 'Reason for audit history', 90)),
    ),
  execute(i, config) {
    return handle(i, pgDb.pool, config);
  },
};
