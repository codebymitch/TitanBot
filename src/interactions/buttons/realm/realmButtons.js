// src/interactions/buttons/realm/realmButtons.js — Persistent buttons for Me:Zero Fracture

import {
  handleChallengeButton,
  handleJointGiveawayButton,
  handleRealmPuzzleButton,
  handleSignOathButton,
} from '../../../services/realmService.js';

export default [
  {
    name: 'realm_challenge_accept',
    async execute(interaction, client, args) {
      await handleChallengeButton(interaction, client, 'accept', args[0]);
    },
  },
  {
    name: 'realm_challenge_decline',
    async execute(interaction, client, args) {
      await handleChallengeButton(interaction, client, 'decline', args[0]);
    },
  },
  {
    name: 'realm_oath',
    async execute(interaction, client, args) {
      await handleSignOathButton(interaction, client, args[0]);
    },
  },
  {
    name: 'realm_gw_join',
    async execute(interaction, client, args) {
      await handleJointGiveawayButton(interaction, client, args[0]);
    },
  },
  {
    name: 'realm_puz',
    async execute(interaction, client, args) {
      await handleRealmPuzzleButton(interaction, client, args[0], args[1]);
    },
  },
];
