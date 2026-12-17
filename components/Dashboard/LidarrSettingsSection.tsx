"use client"

import React, { useEffect, useState } from "react"
import { fetchLidarrOptions } from "@/lib/lidarr/client"
import type { LidarrOptions, ReleaseMode } from "@/lib/lidarr/types"
import {
  loadLidarrSettings,
  saveLidarrSettings,
  type LidarrSettings,
} from "@/lib/settings/lidarr-settings"

interface LidarrSettingsSectionProps {
  settings: LidarrSettings
  isAuthorised: boolean
}

type OptionsOutcome =
  | { kind: "loaded"; options: LidarrOptions }
  | { kind: "error"; message: string }

interface OptionsResult {
  accessCode: string
  outcome: OptionsOutcome
}

type OptionsState = { kind: "loading" } | OptionsOutcome

const DEFAULT_MODE_CHOICES: { mode: ReleaseMode; label: string }[] = [
  { mode: "full-release", label: "Full release" },
  { mode: "single", label: "Just this song" },
]

const selectClassName =
  "mt-1 w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"

const describeMetadataProfile = ({
  name,
  allowsSingles,
  allowsEps,
}: LidarrOptions["metadataProfiles"][number]): string => {
  if (allowsSingles && allowsEps) return name
  if (allowsSingles) return `${name} (no EPs)`

  return allowsEps ? `${name} (no singles)` : `${name} (albums only)`
}

const labelClassName =
  "block text-sm font-medium text-zinc-900 dark:text-zinc-100"

export function LidarrSettingsSection({
  settings,
  isAuthorised,
}: LidarrSettingsSectionProps): React.ReactElement {
  const [accessCodeInput, setAccessCodeInput] = useState(settings.accessCode)
  const [optionsResult, setOptionsResult] = useState<OptionsResult | null>(
    null,
  )
  const optionsState: OptionsState =
    optionsResult?.accessCode === settings.accessCode
      ? optionsResult.outcome
      : { kind: "loading" }

  useEffect(() => {
    if (!isAuthorised) return

    let isCurrent = true
    const requestedAccessCode = settings.accessCode

    fetchLidarrOptions(requestedAccessCode)
      .then(
        (options): OptionsOutcome => ({ kind: "loaded", options }),
        (error: unknown): OptionsOutcome => ({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Could not load Lidarr options.",
        }),
      )
      .then((outcome) => {
        if (isCurrent) {
          setOptionsResult({ accessCode: requestedAccessCode, outcome })
        }
      })

    return (): void => {
      isCurrent = false
    }
  }, [isAuthorised, settings.accessCode])

  const updateSettings = (changes: Partial<LidarrSettings>): void =>
    saveLidarrSettings({ ...loadLidarrSettings(), ...changes })

  const handleSaveAccessCode = (): void =>
    updateSettings({ accessCode: accessCodeInput })

  const hasSavedCode = settings.accessCode.trim() !== ""

  return (
    <div
      role="tabpanel"
      id="settings-panel-lidarr"
      aria-labelledby="settings-tab-lidarr"
      className="space-y-6"
    >
      <div>
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Lidarr
        </h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Requires self-hosting NaviSpot with LIDARR_URL, LIDARR_API_KEY and
          LIDARR_ACCESS_CODE set; NaviSpot&apos;s server must be able to reach
          Lidarr.
        </p>
      </div>

      <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4">
        <label htmlFor="lidarr-access-code" className={labelClassName}>
          Access code
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id="lidarr-access-code"
            type="password"
            autoComplete="off"
            value={accessCodeInput}
            onChange={(event) => setAccessCodeInput(event.target.value)}
            className="flex-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={handleSaveAccessCode}
            className="shrink-0 rounded-lg px-4 py-2 text-sm font-medium bg-green-500 hover:bg-green-600 text-white transition-colors cursor-pointer"
          >
            Save
          </button>
        </div>
        {!isAuthorised && hasSavedCode && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">
            Access code not accepted
          </p>
        )}
      </div>

      {isAuthorised && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 space-y-4">
          {optionsState.kind === "loading" && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Loading Lidarr options...
            </p>
          )}

          {optionsState.kind === "error" && (
            <p className="text-sm text-red-600 dark:text-red-400">
              {optionsState.message}
            </p>
          )}

          {optionsState.kind === "loaded" && (
            <>
              <div>
                <label htmlFor="lidarr-root-folder" className={labelClassName}>
                  Root folder
                </label>
                <select
                  id="lidarr-root-folder"
                  value={settings.rootFolderPath ?? ""}
                  onChange={(event) =>
                    updateSettings({ rootFolderPath: event.target.value })
                  }
                  className={selectClassName}
                >
                  <option value="" disabled>
                    Select a root folder
                  </option>
                  {optionsState.options.rootFolders.map((folder) => (
                    <option key={folder.path} value={folder.path}>
                      {folder.path}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="lidarr-quality-profile"
                  className={labelClassName}
                >
                  Quality profile
                </label>
                <select
                  id="lidarr-quality-profile"
                  value={settings.qualityProfileId ?? ""}
                  onChange={(event) =>
                    updateSettings({
                      qualityProfileId: Number(event.target.value),
                    })
                  }
                  className={selectClassName}
                >
                  <option value="" disabled>
                    Select a quality profile
                  </option>
                  {optionsState.options.qualityProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="lidarr-metadata-profile"
                  className={labelClassName}
                >
                  Metadata profile
                </label>
                <select
                  id="lidarr-metadata-profile"
                  value={settings.metadataProfileId ?? ""}
                  onChange={(event) =>
                    updateSettings({
                      metadataProfileId: Number(event.target.value),
                    })
                  }
                  className={selectClassName}
                >
                  <option value="" disabled>
                    Select a metadata profile
                  </option>
                  {optionsState.options.metadataProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {describeMetadataProfile(profile)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <fieldset>
            <legend className={labelClassName}>Default request mode</legend>
            <div className="mt-2 flex gap-4">
              {DEFAULT_MODE_CHOICES.map(({ mode, label }) => (
                <label
                  key={mode}
                  className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300"
                >
                  <input
                    type="radio"
                    name="lidarr-default-mode"
                    checked={settings.defaultMode === mode}
                    onChange={() => updateSettings({ defaultMode: mode })}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </div>
  )
}
