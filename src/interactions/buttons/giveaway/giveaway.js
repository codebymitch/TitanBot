import {
  giveawayJoinHandler,
  giveawayLeaveHandler,
  giveawayParticipantsHandler,
  giveawayParticipantsPrevHandler,
  giveawayParticipantsNextHandler,
  giveawayParticipantsGotoHandler,
  giveawayParticipantsRemoveHandler,
  giveawayEndHandler,
  giveawayRerollHandler,
  giveawayViewHandler,
} from '../../../handlers/giveawayButtons.js';

function fromCustomId(handler) {
  return {
    name: handler.customId,
    execute: handler.execute,
  };
}

export default [
  fromCustomId(giveawayJoinHandler),
  fromCustomId(giveawayLeaveHandler),
  fromCustomId(giveawayParticipantsHandler),
  fromCustomId(giveawayParticipantsPrevHandler),
  fromCustomId(giveawayParticipantsNextHandler),
  fromCustomId(giveawayParticipantsGotoHandler),
  fromCustomId(giveawayParticipantsRemoveHandler),
  fromCustomId(giveawayEndHandler),
  fromCustomId(giveawayRerollHandler),
  fromCustomId(giveawayViewHandler),
];