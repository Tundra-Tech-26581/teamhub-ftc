import { lazy, Suspense, type ComponentProps } from 'react';
import type { IntegrationClient } from '@teamhub/sdk';

// The cost dialog loads only when a purchase request is opened, keeping the site's first load small.
const PurchaseCost = lazy(() => import('./ui'));

const client: IntegrationClient = {
  id: 'purchases+finance',
  slots: {
    'purchases.request.actions': (p: ComponentProps<typeof PurchaseCost>) => (
      <Suspense fallback={null}>
        <PurchaseCost {...p} />
      </Suspense>
    ),
  },
};
export default client;
