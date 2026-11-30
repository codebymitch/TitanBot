// applicationService.js

import { logger } from '../utils/logger.js';
import { createError, ErrorTypes } from '../utils/errorHandler.js';
import { PermissionFlagsBits } from 'discord.js';
import { sanitizeInput, sanitizeMarkdown } from '../utils/validation.js';
import {
    getApplicationSettings,
    saveApplicationSettings,
    getApplication,
    getApplications,
    createApplication,
    updateApplication,
    getUserApplications as fetchUserApplicationsFromDb,
    getApplicationRoles,
    saveApplicationRoles,
} from '../utils/database.js';
import botConfig from '../config/bot.js';

const applicationCooldowns = new Map();
const APPLICATION_SUBMIT_COOLDOWN = (botConfig?.applications?.applicationCooldown ?? 24) * 60 * 60 * 1000;

class ApplicationService {
    static sanitizeApplicationText(value, maxLength) {
        return sanitizeMarkdown(sanitizeInput(String(value ?? ''), maxLength));
    }

    static validateApplicationSubmission(data) {
        if (!data?.guildId || !data?.userId || !data?.roleId) {
            throw createError(
                'Missing required fields for application submission',
                ErrorTypes.VALIDATION,
                'Invalid application data. Please try again.',
                { data },
            );
        }

        if (!Array.isArray(data.answers) || data.answers.length === 0) {
            throw createError(
                'Application must have answers',
                ErrorTypes.VALIDATION,
                'You must answer all application questions.',
                { data },
            );
        }

        for (const answer of data.answers) {
            const sanitizedQuestion = this.sanitizeApplicationText(answer?.question, 200);
            const sanitizedAnswer = this.sanitizeApplicationText(answer?.answer, 1000);

            if (!sanitizedQuestion || !sanitizedAnswer) {
                throw createError(
                    'Invalid answer format',
                    ErrorTypes.VALIDATION,
                    'All questions must have answers.',
                    { answer },
                );
            }

            if (sanitizedAnswer.length > 1000) {
                throw createError(
                    'Answer too long',
                    ErrorTypes.VALIDATION,
                    'Each answer must be less than 1000 characters.',
                    { length: sanitizedAnswer.length },
                );
            }

            if (sanitizedAnswer.trim().length < 10) {
                throw createError(
                    'Answer too short',
                    ErrorTypes.VALIDATION,
                    'Please provide meaningful answers (at least 10 characters).',
                    { length: sanitizedAnswer.length },
                );
            }
        }

        return true;
    }

    static checkApplicationCooldown(userId) {
        const now = Date.now();
        const cooldownKey = `submit_${userId}`;
        const lastSubmit = applicationCooldowns.get(cooldownKey);

        if (lastSubmit && now - lastSubmit < APPLICATION_SUBMIT_COOLDOWN) {
            const remainingTime = Math.ceil((APPLICATION_SUBMIT_COOLDOWN - (now - lastSubmit)) / 1000);
            throw createError(
                'Application submission on cooldown',
                ErrorTypes.RATE_LIMIT,
                `Please wait ${Math.ceil(remainingTime / 60)} minute(s) before submitting another application.`,
                { remainingTime, userId },
            );
        }

        applicationCooldowns.set(cooldownKey, now);
        return true;
    }

    static async checkManagerPermission(client, guildId, member) {
        const settings = await getApplicationSettings(client, guildId);

        const hasManageGuild = Boolean(member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
        const hasManagerRole = Boolean(
            Array.isArray(settings?.managerRoles) &&
            settings.managerRoles.some((roleId) => member?.roles?.cache?.has?.(roleId)),
        );

        if (!hasManageGuild && !hasManagerRole) {
            throw createError(
                'User lacks permission to manage applications',
                ErrorTypes.PERMISSION,
                'You do not have permission to manage applications.',
                { userId: member?.id, guildId },
            );
        }

        return true;
    }

    static async submitApplication(client, data) {
        try {
            this.validateApplicationSubmission(data);
            this.checkApplicationCooldown(data.userId);

            const settings = await getApplicationSettings(client, data.guildId);
            if (!settings?.enabled) {
                throw createError(
                    'Applications are disabled',
                    ErrorTypes.CONFIGURATION,
                    'Applications are currently disabled in this server.',
                    { guildId: data.guildId },
                );
            }

            const rawUserApps = await fetchUserApplicationsFromDb(client, data.guildId, data.userId);
            const userApps = Array.isArray(rawUserApps) ? rawUserApps : [];
            const pendingApp = userApps.find((app) => app.status === 'pending');

            if (pendingApp) {
                throw createError(
                    'User already has pending application',
                    ErrorTypes.VALIDATION,
                    'You already have a pending application. Please wait for it to be reviewed.',
                    { userId: data.userId, pendingAppId: pendingApp.id },
                );
            }

            const sanitizedData = {
                ...data,
                answers: data.answers.map((answer) => ({
                    question: this.sanitizeApplicationText(answer.question, 200),
                    answer: this.sanitizeApplicationText(answer.answer, 1000),
                })),
            };

            const application = await createApplication(client, sanitizedData);

            logger.info('Application submitted', {
                applicationId: application?.id,
                userId: data.userId,
                guildId: data.guildId,
                roleId: data.roleId,
                roleName: data.roleName,
            });

            return application;
        } catch (error) {
            logger.error('Error submitting application', {
                error: error.message,
                userId: data?.userId,
                guildId: data?.guildId,
                stack: error.stack,
            });
            throw error;
        }
    }

    static async reviewApplication(client, guildId, applicationId, reviewData) {
        try {
            const { action, reason, reviewerId } = reviewData || {};

            if (!['approve', 'deny'].includes(action)) {
                throw createError(
                    'Invalid review action',
                    ErrorTypes.VALIDATION,
                    'Review action must be either approve or deny.',
                    { action },
                );
            }

            const application = await getApplication(client, guildId, applicationId);
            if (!application) {
                throw createError(
                    'Application not found',
                    ErrorTypes.CONFIGURATION,
                    'The application you are trying to review does not exist.',
                    { applicationId, guildId },
                );
            }

            if (application.status !== 'pending') {
                throw createError(
                    'Application already processed',
                    ErrorTypes.VALIDATION,
                    'This application has already been reviewed.',
                    { applicationId, status: application.status },
                );
            }

            const status = action === 'approve' ? 'approved' : 'denied';
            const sanitizedReason = reason ? String(reason).trim().substring(0, 500) : 'No reason provided.';

            const updatedApplication = await updateApplication(client, guildId, applicationId, {
                status,
                reviewer: reviewerId,
                reviewMessage: sanitizedReason,
                reviewedAt: new Date().toISOString(),
            });

            logger.info('Application reviewed', {
                applicationId,
                guildId,
                status,
                reviewerId,
                userId: application.userId,
            });

            return updatedApplication;
        } catch (error) {
            logger.error('Error reviewing application', {
                error: error.message,
                applicationId,
                guildId,
                stack: error.stack,
            });
            throw error;
        }
    }

    static async getApplicationsList(client, guildId, filters = {}) {
        try {
            const rawApplications = await getApplications(client, guildId, filters);
            const applications = Array.isArray(rawApplications) ? rawApplications : [];

            logger.debug('Applications retrieved', {
                guildId,
                count: applications.length,
                filters,
            });

            return applications;
        } catch (error) {
            logger.error('Error getting applications list', {
                error: error.message,
                guildId,
                filters,
                stack: error.stack,
            });
            throw createError(
                'Failed to retrieve applications',
                ErrorTypes.DATABASE,
                'An error occurred while retrieving applications.',
                { guildId, filters },
            );
        }
    }

    static async updateSettings(client, guildId, updates) {
        try {
            const nextUpdates = updates && typeof updates === 'object' ? { ...updates } : {};

            if (nextUpdates.logChannelId && typeof nextUpdates.logChannelId !== 'string') {
                throw createError(
                    'Invalid log channel ID',
                    ErrorTypes.VALIDATION,
                    'Invalid channel ID provided.',
                    { logChannelId: nextUpdates.logChannelId },
                );
            }

            if (nextUpdates.managerRoles && !Array.isArray(nextUpdates.managerRoles)) {
                throw createError(
                    'Invalid manager roles format',
                    ErrorTypes.VALIDATION,
                    'Manager roles must be an array.',
                    { managerRoles: nextUpdates.managerRoles },
                );
            }

            if (nextUpdates.questions) {
                if (!Array.isArray(nextUpdates.questions) || nextUpdates.questions.length === 0) {
                    throw createError(
                        'Invalid questions format',
                        ErrorTypes.VALIDATION,
                        'Questions must be a non-empty array.',
                        { questions: nextUpdates.questions },
                    );
                }

                nextUpdates.questions = nextUpdates.questions.map((q) =>
                    typeof q === 'string' ? q.trim().substring(0, 100) : q,
                );
            }

            await saveApplicationSettings(client, guildId, nextUpdates);
            const updatedSettings = await getApplicationSettings(client, guildId);

            logger.info('Application settings updated', {
                guildId,
                updates: Object.keys(nextUpdates),
            });

            return updatedSettings;
        } catch (error) {
            logger.error('Error updating application settings', {
                error: error.message,
                guildId,
                updates,
                stack: error.stack,
            });
            throw error;
        }
    }

    static async manageApplicationRoles(client, guildId, data) {
        try {
            const { action, roleId, name } = data || {};
            const rawRoles = await getApplicationRoles(client, guildId);
            const currentRoles = Array.isArray(rawRoles) ? [...rawRoles] : [];

            if (action === 'add') {
                if (!roleId) {
                    throw createError(
                        'Missing role ID',
                        ErrorTypes.VALIDATION,
                        'You must specify a role to add.',
                        { action },
                    );
                }

                if (currentRoles.some((appRole) => appRole.roleId === roleId)) {
                    throw createError(
                        'Role already configured',
                        ErrorTypes.VALIDATION,
                        'This role is already configured for applications.',
                        { roleId },
                    );
                }

                currentRoles.push({
                    roleId,
                    name: name ? String(name).trim().substring(0, 50) : 'Application Role',
                });

                await saveApplicationRoles(client, guildId, currentRoles);

                logger.info('Application role added', {
                    guildId,
                    roleId,
                    name,
                });
            } else if (action === 'remove') {
                if (!roleId) {
                    throw createError(
                        'Missing role ID',
                        ErrorTypes.VALIDATION,
                        'You must specify a role to remove.',
                        { action },
                    );
                }

                const roleIndex = currentRoles.findIndex((appRole) => appRole.roleId === roleId);
                if (roleIndex === -1) {
                    throw createError(
                        'Role not configured',
                        ErrorTypes.VALIDATION,
                        'This role is not configured for applications.',
                        { roleId },
                    );
                }

                currentRoles.splice(roleIndex, 1);
                await saveApplicationRoles(client, guildId, currentRoles);

                logger.info('Application role removed', {
                    guildId,
                    roleId,
                });
            }

            return currentRoles;
        } catch (error) {
            logger.error('Error managing application roles', {
                error: error.message,
                guildId,
                data,
                stack: error.stack,
            });
            throw error;
        }
    }

    static async getUserApplications(client, guildId, userId) {
        try {
            const rawApplications = await fetchUserApplicationsFromDb(client, guildId, userId);
            const applications = Array.isArray(rawApplications) ? rawApplications : [];

            logger.debug('User applications retrieved', {
                guildId,
                userId,
                count: applications.length,
            });

            return applications;
        } catch (error) {
            logger.error('Error getting user applications', {
                error: error.message,
                guildId,
                userId,
                stack: error.stack,
            });
            throw createError(
                'Failed to retrieve your applications',
                ErrorTypes.DATABASE,
                'An error occurred while retrieving your applications.',
                { guildId, userId },
            );
        }
    }

    static async getSingleApplication(client, guildId, applicationId) {
        try {
            const application = await getApplication(client, guildId, applicationId);

            if (!application) {
                throw createError(
                    'Application not found',
                    ErrorTypes.CONFIGURATION,
                    'The application you are looking for does not exist.',
                    { applicationId, guildId },
                );
            }

            return application;
        } catch (error) {
            logger.error('Error getting application', {
                error: error.message,
                applicationId,
                guildId,
                stack: error.stack,
            });
            throw error;
        }
    }
}

export default ApplicationService;
