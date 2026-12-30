import { Provider as ProviderId } from '@common/types';
import { FetchFn, Provider } from './provider';
import { createGoogleCalendarProvider, GoogleCalendarProvider } from './google-calendar';
import { createLinearProvider, LinearProvider } from './linear';

// Provider id to implementation. The integrations area looks providers up here instead of importing
// them, so tests can register a fake.
export type ProviderRegistry = ReadonlyMap<ProviderId, Provider>;

// Each provider id's own implementation, for a feature specific to one provider
// (withProvider, gate.ts). A registry maps each id to that provider's implementation.
export interface ProviderTypes {
  [ProviderId.LINEAR]: LinearProvider;
  [ProviderId.GOOGLE_CALENDAR]: GoogleCalendarProvider;
}

export interface ProviderRegistryOptions {
  fetch: FetchFn;
}

// the providers the app ships
export function createProviderRegistry(options: ProviderRegistryOptions): ProviderRegistry {
  const providers: Provider[] = [
    createLinearProvider({ fetch: options.fetch }),
    createGoogleCalendarProvider({ fetch: options.fetch }),
  ];
  return new Map(providers.map((provider) => [provider.id, provider]));
}

export function getProvider(registry: ProviderRegistry, id: ProviderId): Provider {
  const provider = registry.get(id);
  if (!provider) throw new Error(`No provider is registered for ${id}`);
  return provider;
}
