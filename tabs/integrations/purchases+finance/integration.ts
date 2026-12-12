import { defineIntegration } from '@teamhub/sdk/define';

export default defineIntegration({
  id: 'purchases+finance',
  requires: ['purchases', 'finance'],
  prefix: 'ix_purfin_',
  summary: 'Ordered purchases record what they cost and where the money came from; purchases paid with HCB are matched to their HCB charge automatically.',
  down: '',
});
