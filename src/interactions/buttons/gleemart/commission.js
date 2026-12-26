import { pgDb } from '../../../utils/postgresDatabase.js';
import { handle } from '../../../services/gleemart/commissions.js';

export default {
  name: 'gmcommission',
  execute(i, client, args) {
    return handle(i, pgDb.pool, null, args);
  },
};
