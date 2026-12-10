import type { ReactNode } from 'react';
import { Heading, Page, PageContent } from '@renderer/components';
import { DataStorageSettings, ImportExportSettings } from '../components/DataStorageSettings';
import {
  PreferencesSettings,
  ResetSettingsSection,
  WorkspaceSettings,
} from '../components/GeneralSettings';
import { CalendarSettingsSection, TasksSettings } from '../components/sections';
import styles from '../components/SettingsPage.module.css';

// The settings' sections, a page each (/app/$workspaceId/settings/<section>). The settings'
// sidebar lists them under Current workspace (General, Integrations, Import & export) and All
// workspaces (Preferences, Tasks, Calendar, Data & storage). Every control writes its one setting
// as it changes.

/**
 * A section's page: its 640px column with the section's title (24px) and what it covers, then its
 * groups. The title bar reads "Settings · <section>".
 */
export function SettingsSectionPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Page title={`Settings · ${title}`}>
      <PageContent layout="settings" data-testid="page">
        <header>
          <Heading level={1} variant="document">
            {title}
          </Heading>
          <p className={styles.lead}>{description}</p>
        </header>
        <div className={styles.sections}>{children}</div>
      </PageContent>
    </Page>
  );
}

export function GeneralSettingsPage() {
  return (
    <SettingsSectionPage title="General" description="This workspace’s name and colour.">
      <WorkspaceSettings />
    </SettingsSectionPage>
  );
}

export function ImportExportSettingsPage() {
  return (
    <SettingsSectionPage
      title="Import & export"
      description="Bring tasks and notes into this workspace, or save a copy of them."
    >
      <ImportExportSettings />
    </SettingsSectionPage>
  );
}

export function PreferencesSettingsPage() {
  return (
    <SettingsSectionPage
      title="Preferences"
      description="How DevBrain looks, opens and asks before it acts, in every workspace."
    >
      <PreferencesSettings />
    </SettingsSectionPage>
  );
}

export function TasksSettingsPage() {
  return (
    <SettingsSectionPage
      title="Tasks"
      description="How tasks are made and listed, in every workspace."
    >
      <TasksSettings />
    </SettingsSectionPage>
  );
}

export function CalendarSettingsPage() {
  return (
    <SettingsSectionPage title="Calendar" description="How the calendar looks, in every workspace.">
      <CalendarSettingsSection />
    </SettingsSectionPage>
  );
}

export function DataStorageSettingsPage() {
  return (
    <SettingsSectionPage
      title="Data & storage"
      description="Where DevBrain keeps your workspaces, and putting its settings back."
    >
      <DataStorageSettings />
      <ResetSettingsSection />
    </SettingsSectionPage>
  );
}
