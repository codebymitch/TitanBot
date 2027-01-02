/**
 * Single source of truth for the PostgreSQL schema.
 *
 * Both the runtime auto-create path (src/utils/postgresDatabase.js) and the
 * standalone migration script (scripts/migrate.js) build the database from these
 * definitions, so the schema can never diverge between them.
 */

import { pgConfig } from '../../config/database/postgres.js';

const t = pgConfig.tables;

export const tableStatements = [
    `CREATE TABLE IF NOT EXISTS ${t.guilds} (
        id VARCHAR(20) PRIMARY KEY,
        config JSONB DEFAULT '{}',
        counters JSONB DEFAULT '[]',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.users} (
        id VARCHAR(20) PRIMARY KEY,
        username VARCHAR(100),
        discriminator VARCHAR(10),
        avatar VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.guild_users} (
        guild_id VARCHAR(20),
        user_id VARCHAR(20),
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES ${t.users}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.birthdays} (
        guild_id VARCHAR(20),
        user_id VARCHAR(20),
        month INTEGER NOT NULL,
        day INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES ${t.users}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.giveaways} (
        id SERIAL PRIMARY KEY,
        guild_id VARCHAR(20),
        message_id VARCHAR(20) NOT NULL,
        channel_id VARCHAR(20),
        host_id VARCHAR(20),
        prize TEXT,
        winners JSONB NOT NULL DEFAULT '[]',
        winner_count INTEGER DEFAULT 1,
        winners_count INTEGER DEFAULT 1,
        economy_amount BIGINT DEFAULT 0,
        ping_role_id VARCHAR(20),
        required_role_id VARCHAR(20),
        required_level INTEGER,
        extra_entries JSONB NOT NULL DEFAULT '{}',
        extra_entries_role_id VARCHAR(20),
        extra_entries_bonus INTEGER DEFAULT 0,
        claim_time BIGINT DEFAULT 0,
        winner_role_id VARCHAR(20),
        color VARCHAR(32),
        end_color VARCHAR(32),
        image_url TEXT,
        thumbnail_url TEXT,
        ended BOOLEAN DEFAULT false,
        participants JSONB NOT NULL DEFAULT '[]',
        extra_config JSONB NOT NULL DEFAULT '{}',
        data JSONB NOT NULL DEFAULT '{}',
        ends_at TIMESTAMP,
        end_time BIGINT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        UNIQUE(guild_id, message_id)
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.giveaways_kv} (
        id VARCHAR(64) PRIMARY KEY,
        guild_id VARCHAR(32) NOT NULL,
        message_id VARCHAR(32) NOT NULL,
        ends_at BIGINT NOT NULL DEFAULT 0,
        ended BOOLEAN NOT NULL DEFAULT false,
        payload JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, message_id)
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.tickets} (
        guild_id VARCHAR(20),
        channel_id VARCHAR(20) PRIMARY KEY,
        data JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.afk_status} (
        guild_id VARCHAR(20),
        user_id VARCHAR(20),
        reason TEXT,
        status_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES ${t.users}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.welcome_configs} (
        guild_id VARCHAR(20) PRIMARY KEY,
        config JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.leveling_configs} (
        guild_id VARCHAR(20) PRIMARY KEY,
        config JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.user_levels} (
        guild_id VARCHAR(20),
        user_id VARCHAR(20),
        xp BIGINT DEFAULT 0,
        level INTEGER DEFAULT 0,
        total_xp BIGINT DEFAULT 0,
        last_message TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_xp_at BIGINT DEFAULT 0,
        rank INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES ${t.users}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.economy} (
        guild_id VARCHAR(20),
        user_id VARCHAR(20),
        balance BIGINT DEFAULT 0,
        bank BIGINT DEFAULT 0,
        data JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES ${t.users}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.verification_audit} (
        id SERIAL PRIMARY KEY,
        guild_id VARCHAR(20) NOT NULL,
        user_id VARCHAR(20) NOT NULL,
        action VARCHAR(50) NOT NULL,
        source VARCHAR(50),
        moderator_id VARCHAR(20),
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.ticket_transcripts} (
        id SERIAL PRIMARY KEY,
        guild_id VARCHAR(20) NOT NULL,
        channel_id VARCHAR(20) NOT NULL,
        ticket_number VARCHAR(32),
        channel_name VARCHAR(120),
        owner_user_id VARCHAR(20),
        closed_by_id VARCHAR(20),
        html_content TEXT NOT NULL,
        text_content TEXT NOT NULL,
        message_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, channel_id)
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.invite_tracking} (
        guild_id VARCHAR(20),
        inviter_id VARCHAR(20),
        invite_code VARCHAR(20),
        uses INTEGER DEFAULT 0,
        data JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, invite_code),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.application_roles} (
        guild_id VARCHAR(20),
        role_id VARCHAR(20),
        data JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, role_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.temp_data} (
        key VARCHAR(255) PRIMARY KEY,
        value JSONB NOT NULL,
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.cache_data} (
        key VARCHAR(255) PRIMARY KEY,
        value JSONB NOT NULL,
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.guild_channel_locks} (
        guild_id VARCHAR(20) PRIMARY KEY,
        category_id VARCHAR(20),
        economy_channel_id VARCHAR(20),
        crime_channel_id VARCHAR(20),
        games_channel_id VARCHAR(20),
        puzzle_channel_id VARCHAR(20),
        party_channel_id VARCHAR(20),
        events_channel_id VARCHAR(20),
        giveaways_channel_id VARCHAR(20),
        ticket_channel_id VARCHAR(20),
        transcripts_channel_id VARCHAR(20),
        staff_channel_id VARCHAR(20),
        mod_logs_channel_id VARCHAR(20),
        member_logs_channel_id VARCHAR(20),
        members_counter_channel_id VARCHAR(20),
        status_channel_id VARCHAR(20),
        welcome_channel_id VARCHAR(20),
        rules_channel_id VARCHAR(20),
        boosts_channel_id VARCHAR(20),
        level_channel_id VARCHAR(20),
        selfroles_channel_id VARCHAR(20),
        activity_info_channel_id VARCHAR(20),
        economy_info_channel_id VARCHAR(20),
        casino_channel_id VARCHAR(20),
        music_channel_id VARCHAR(20),
        jtc_channel_id VARCHAR(20),
        rules_message_id VARCHAR(20),
        selfroles_message_id VARCHAR(20),
        ticket_panel_message_id VARCHAR(20),
        wanted_board_message_id VARCHAR(20),
        crime_rules_message_id VARCHAR(20),
        casino_rules_message_id VARCHAR(20),
        activity_info_message_id VARCHAR(20),
        economy_info_message_id VARCHAR(20),
        music_guide_message_id VARCHAR(20),
        ping_role_ids JSONB DEFAULT '{}',
        auto_panel_messages JSONB DEFAULT '{}',
        created_ids JSONB DEFAULT '{}',
        created_channel_ids JSONB DEFAULT '[]',
        created_category_ids JSONB DEFAULT '[]',
        created_role_ids JSONB DEFAULT '[]',
        last_synced_version INTEGER NOT NULL DEFAULT 0,
        last_prompted_version INTEGER NOT NULL DEFAULT 0,
        last_notified_setup_hash VARCHAR(64),
        last_setup_dm_id VARCHAR(20),
        last_setup_channel_id VARCHAR(20),
        enforce_channels BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.reaction_roles} (
        id SERIAL PRIMARY KEY,
        guild_id VARCHAR(20) NOT NULL,
        channel_id VARCHAR(20) NOT NULL,
        message_id VARCHAR(20) NOT NULL,
        emoji VARCHAR(128) NOT NULL,
        role_id VARCHAR(20) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, message_id, emoji),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.automod_strikes} (
        guild_id VARCHAR(20) NOT NULL,
        user_id VARCHAR(20) NOT NULL,
        strikes INTEGER NOT NULL DEFAULT 0,
        total_offenses INTEGER NOT NULL DEFAULT 0,
        last_reason TEXT,
        last_offense_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.custom_commands} (
        guild_id VARCHAR(20) NOT NULL,
        name VARCHAR(64) NOT NULL,
        response TEXT NOT NULL,
        title VARCHAR(256),
        created_by VARCHAR(20),
        uses INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, name),
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.guild_subscriptions} (
        guild_id VARCHAR(20) PRIMARY KEY,
        tier VARCHAR(20) NOT NULL DEFAULT 'free',
        status VARCHAR(32) NOT NULL DEFAULT 'free',
        unlock_source VARCHAR(32),
        instagram_username TEXT,
        expires_at BIGINT,
        remaining_ms BIGINT NOT NULL DEFAULT 0,
        pause_reason TEXT,
        owner_id TEXT,
        topgg_claimed_at BIGINT,
        milestone_50_claimed BOOLEAN NOT NULL DEFAULT false,
        milestone_notified_at BIGINT,
        billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
        currency VARCHAR(8) NOT NULL DEFAULT 'USD',
        provider VARCHAR(32),
        provider_customer_id TEXT,
        provider_subscription_id TEXT,
        discord_entitlement_id TEXT,
        subscribed_member_limit INTEGER,
        member_limit INTEGER DEFAULT 1000,
        auto_scale_tier BOOLEAN NOT NULL DEFAULT true,
        grace_period_until TIMESTAMPTZ,
        grace_target_tier VARCHAR(20),
        grace_notified_at TIMESTAMPTZ,
        current_period_start TIMESTAMPTZ,
        current_period_end TIMESTAMPTZ,
        cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
        custom_bot_profile JSONB NOT NULL DEFAULT '{}',
        custom_cards JSONB NOT NULL DEFAULT '{}',
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES ${t.guilds}(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.billing_events} (
        event_id TEXT PRIMARY KEY,
        provider VARCHAR(32) NOT NULL,
        event_type TEXT NOT NULL,
        guild_id VARCHAR(20),
        amount_minor BIGINT NOT NULL DEFAULT 0,
        currency VARCHAR(8),
        status VARCHAR(32) NOT NULL DEFAULT 'processed',
        payload JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.promo_codes} (
        code TEXT PRIMARY KEY,
        duration_days INTEGER NOT NULL DEFAULT 7,
        max_uses INTEGER NOT NULL DEFAULT 1,
        used_count INTEGER NOT NULL DEFAULT 0,
        expires_at BIGINT,
        created_by TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.promo_redemptions} (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL,
        guild_id VARCHAR(20) NOT NULL,
        redeemed_by TEXT,
        redeemed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (code, guild_id)
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.realm_links} (
        id VARCHAR(64) PRIMARY KEY,
        guild_a_id VARCHAR(20) NOT NULL,
        guild_b_id VARCHAR(20) NOT NULL,
        guild_a_alignment VARCHAR(24) NOT NULL DEFAULT 'bright_golden',
        guild_b_alignment VARCHAR(24) NOT NULL DEFAULT 'dark_crimson',
        guild_a_channel_id VARCHAR(20),
        guild_b_channel_id VARCHAR(20),
        guild_a_council_channel_id VARCHAR(20),
        guild_b_council_channel_id VARCHAR(20),
        mode VARCHAR(24) NOT NULL DEFAULT 'peace',
        status VARCHAR(24) NOT NULL DEFAULT 'active',
        guild_a_score INTEGER NOT NULL DEFAULT 0,
        guild_b_score INTEGER NOT NULL DEFAULT 0,
        guild_a_raids INTEGER NOT NULL DEFAULT 0,
        guild_b_raids INTEGER NOT NULL DEFAULT 0,
        guild_a_gifts BIGINT NOT NULL DEFAULT 0,
        guild_b_gifts BIGINT NOT NULL DEFAULT 0,
        rebalance_side VARCHAR(1),
        rebalance_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1.00,
        rebalance_shield_until BIGINT NOT NULL DEFAULT 0,
        rebalance_expires_at BIGINT NOT NULL DEFAULT 0,
        active_treaty_id VARCHAR(64),
        ceasefire_until BIGINT NOT NULL DEFAULT 0,
        oath_breaker_guild_id VARCHAR(20),
        metadata JSONB NOT NULL DEFAULT '{}',
        linked_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        sealed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.realm_requests} (
        id VARCHAR(64) PRIMARY KEY,
        request_type VARCHAR(24) NOT NULL,
        code VARCHAR(16) UNIQUE,
        from_guild_id VARCHAR(20) NOT NULL,
        to_guild_id VARCHAR(20),
        from_owner_id VARCHAR(20) NOT NULL,
        to_owner_id VARCHAR(20),
        from_alignment VARCHAR(24) NOT NULL DEFAULT 'bright_golden',
        requested_mode VARCHAR(24) NOT NULL DEFAULT 'peace',
        status VARCHAR(24) NOT NULL DEFAULT 'pending',
        dm_message_id VARCHAR(20),
        dm_channel_id VARCHAR(20),
        alert_message_id VARCHAR(20),
        alert_channel_id VARCHAR(20),
        expires_at BIGINT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,

    `CREATE TABLE IF NOT EXISTS ${t.realm_councils} (
        id VARCHAR(64) PRIMARY KEY,
        link_id VARCHAR(64) NOT NULL,
        session_type VARCHAR(24) NOT NULL DEFAULT 'decree',
        topic TEXT,
        terms_type VARCHAR(32),
        duration_key VARCHAR(16),
        duration_ms BIGINT NOT NULL DEFAULT 0,
        proposer_guild_id VARCHAR(20) NOT NULL,
        proposer_user_id VARCHAR(20) NOT NULL,
        guild_a_signed_by VARCHAR(20),
        guild_a_signed_at BIGINT,
        guild_b_signed_by VARCHAR(20),
        guild_b_signed_at BIGINT,
        status VARCHAR(24) NOT NULL DEFAULT 'open',
        effective_until BIGINT NOT NULL DEFAULT 0,
        tribute_amount BIGINT NOT NULL DEFAULT 0,
        tribute_paid BOOLEAN NOT NULL DEFAULT false,
        violator_guild_id VARCHAR(20),
        violation_reason TEXT,
        chronicle JSONB NOT NULL DEFAULT '[]',
        message_a_id VARCHAR(20),
        message_b_id VARCHAR(20),
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
];

export const indexStatements = [
    `CREATE INDEX IF NOT EXISTS idx_guild_users_guild_id ON ${t.guild_users}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_guild_users_user_id ON ${t.guild_users}(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_guild_users_guild_user ON ${t.guild_users}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_birthdays_guild_id ON ${t.birthdays}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_birthdays_guild_user ON ${t.birthdays}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_birthdays_month_day ON ${t.birthdays}(month, day)`,
    `CREATE INDEX IF NOT EXISTS idx_giveaways_guild_id ON ${t.giveaways}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_giveaways_ends_at ON ${t.giveaways}(ends_at)`,
    `CREATE INDEX IF NOT EXISTS idx_giveaways_kv_guild_id ON ${t.giveaways_kv}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_giveaways_kv_ended_ends_at ON ${t.giveaways_kv}(ended, ends_at)`,
    `CREATE INDEX IF NOT EXISTS idx_tickets_guild_id ON ${t.tickets}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tickets_expires_at ON ${t.tickets}(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_afk_status_guild_id ON ${t.afk_status}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_afk_status_guild_user ON ${t.afk_status}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_afk_status_expires_at ON ${t.afk_status}(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_user_levels_guild_id ON ${t.user_levels}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_user_levels_guild_user ON ${t.user_levels}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_user_levels_xp ON ${t.user_levels}(xp)`,
    `CREATE INDEX IF NOT EXISTS idx_user_levels_guild_total_xp ON ${t.user_levels}(guild_id, total_xp DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_economy_guild_id ON ${t.economy}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_economy_guild_user ON ${t.economy}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_economy_guild_networth ON ${t.economy}(guild_id, (balance + bank) DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_verification_audit_guild_id ON ${t.verification_audit}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_verification_audit_user_id ON ${t.verification_audit}(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_verification_audit_guild_user ON ${t.verification_audit}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_verification_audit_created_at ON ${t.verification_audit}(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ticket_transcripts_guild_id ON ${t.ticket_transcripts}(guild_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ticket_transcripts_owner ON ${t.ticket_transcripts}(guild_id, owner_user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_temp_data_expires_at ON ${t.temp_data}(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_cache_data_expires_at ON ${t.cache_data}(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_reaction_roles_guild_message ON ${t.reaction_roles}(guild_id, message_id)`,
    `CREATE INDEX IF NOT EXISTS idx_automod_strikes_guild_user ON ${t.automod_strikes}(guild_id, user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_custom_commands_guild_id ON ${t.custom_commands}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_status ON ${t.guild_subscriptions}(status)`,
    `CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_grace ON ${t.guild_subscriptions}(grace_period_until)`,
    `CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_insta ON ${t.guild_subscriptions}(LOWER(instagram_username))`,
    `CREATE INDEX IF NOT EXISTS idx_promo_redemptions_guild ON ${t.promo_redemptions}(guild_id)`,
    `CREATE INDEX IF NOT EXISTS idx_billing_events_guild_id ON ${t.billing_events}(guild_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_realm_links_status_guilds ON ${t.realm_links}(status, guild_a_id, guild_b_id)`,
    `CREATE INDEX IF NOT EXISTS idx_realm_requests_code_status ON ${t.realm_requests}(code, status)`,
    `CREATE INDEX IF NOT EXISTS idx_realm_requests_target_status ON ${t.realm_requests}(to_guild_id, status, expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_realm_councils_link_status ON ${t.realm_councils}(link_id, status, created_at DESC)`,
];

export const UPDATE_TIMESTAMP_FUNCTION = `
    CREATE OR REPLACE FUNCTION update_updated_at_column()
    RETURNS TRIGGER AS $$
    BEGIN
        NEW.updated_at = CURRENT_TIMESTAMP;
        RETURN NEW;
    END;
    $$ language 'plpgsql';
`;

/**
 * Tables that carry an updated_at column maintained by the shared trigger.
 * `name` is the trigger identifier, `table` is the concrete table name.
 */
export const triggerDefinitions = [
    { name: 'update_guilds_updated_at', table: t.guilds },
    { name: 'update_users_updated_at', table: t.users },
    { name: 'update_welcome_configs_updated_at', table: t.welcome_configs },
    { name: 'update_leveling_configs_updated_at', table: t.leveling_configs },
    { name: 'update_user_levels_updated_at', table: t.user_levels },
    { name: 'update_economy_updated_at', table: t.economy },
    { name: 'update_application_roles_updated_at', table: t.application_roles },
    { name: 'update_invite_tracking_updated_at', table: t.invite_tracking },
    { name: 'update_guild_users_updated_at', table: t.guild_users },
    { name: 'update_birthdays_updated_at', table: t.birthdays },
    { name: 'update_giveaways_updated_at', table: t.giveaways },
    { name: 'update_giveaways_kv_updated_at', table: t.giveaways_kv },
    { name: 'update_tickets_updated_at', table: t.tickets },
    { name: 'update_afk_status_updated_at', table: t.afk_status },
    { name: 'update_guild_channel_locks_updated_at', table: t.guild_channel_locks },
    { name: 'update_reaction_roles_updated_at', table: t.reaction_roles },
    { name: 'update_automod_strikes_updated_at', table: t.automod_strikes },
    { name: 'update_custom_commands_updated_at', table: t.custom_commands },
    { name: 'update_guild_subscriptions_updated_at', table: t.guild_subscriptions },
    { name: 'update_realm_links_updated_at', table: t.realm_links },
    { name: 'update_realm_requests_updated_at', table: t.realm_requests },
    { name: 'update_realm_councils_updated_at', table: t.realm_councils },
];
