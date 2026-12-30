// The integrations area: what other areas and the IPC layer import. Detaching is still a class
// (detach.ts), imported from its own file.
export { createIntegrationAccess, type IntegrationAccess } from './access';
export {
  disconnect,
  markNeedsReauth,
  markUnreadableNeedsReauth,
  setIntegrationEnabled,
  setSourceEnabled,
} from './commands';
export { cancelConnect, connectWithApiKey, connectWithOAuth, reconnect } from './connect';
export { getAuth } from './credentials';
export {
  forEachSource,
  sourceProvider,
  withProvider,
  withSource,
  type ProviderAccess,
  type ProviderCallOptions,
  type ProviderCallResult,
  type ProviderSourceCall,
  type SourceCall,
  type SourceOutcome,
  type SourceProvider,
} from './gate';
export { getIntegration, listIntegrations, listProviders, previewDisconnect } from './queries';
export type {
  ConnectOptions,
  DisconnectOptions,
  EnableOptions,
  IntegrationChange,
  ReconnectWith,
} from './types';
