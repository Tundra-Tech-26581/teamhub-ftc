import type { IntegrationClient } from '@teamhub/sdk';

// Database only: Do not disturb pauses phone notifications (see migrations/001_dnd.sql).
const client: IntegrationClient = { id: 'chat+push' };
export default client;
