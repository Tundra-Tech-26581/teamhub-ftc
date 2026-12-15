import { lazy } from 'react';
import type { IntegrationClient } from '@teamhub/sdk';

const client: IntegrationClient = {
  id: 'calendar+driver-practice',
  slots: { 'driver-practice.board.countdown': lazy(() => import('./Countdown')) },
};
export default client;
