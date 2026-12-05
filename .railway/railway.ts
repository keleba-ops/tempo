import { defineRailway, project, service, volume } from "railway/iac";

// Replaces railway.json (Config as Code, retired 2027-01-01). Same behaviour as before the move:
// Nixpacks build, `npm start`, health check, restart on failure, and the /data volume.
//
// The volume MUST stay declared: `railway config apply` deletes resources this file omits, and
// /data holds the live database (trial.db) and its local backups.
// Variables are unmanaged on purpose: secrets (PIN_PEPPER, MAILER_SECRET, ...) stay in Railway, never in git.

// This repository manages only its own resources in the project.
export const partial = "tempo-api";

export default defineRailway(() => {
  const tempoApiVolume = volume("tempo-api-volume", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: "iad",
    sizeMB: 500,
  });

  const tempoApi = service("tempo-api", {
    build: { buildEnvironment: "V3", builder: "NIXPACKS" },
    start: "npm start",
    healthcheck: "/api/health",
    deploy: { restartPolicyType: "ON_FAILURE" },
    replicas: { "iad": 1 },
    volumeMounts: { "/data": tempoApiVolume },
  });

  return project("tempo-api", {
    variables: { managed: false },
    resources: [tempoApi, tempoApiVolume],
  });
});
