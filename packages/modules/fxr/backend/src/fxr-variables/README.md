# fxr-variables

FXR-authored management of instance-wide variables, read in workflows as `$vars.KEY`.

n8n already resolves `$vars` from the `variables` table on every execution, with or without a
license. What a license adds is the ability to create, change and delete rows. This module adds
those routes for instance-wide variables.

| Method | Path                                       | Scope             |
| ------ | ------------------------------------------ | ----------------- |
| GET    | `/rest/fxr-variables`                      | `variable:list`   |
| POST   | `/rest/fxr-variables` `{ key, value }`     | `variable:create` |
| PATCH  | `/rest/fxr-variables/:id` `{ key?, value? }` | `variable:update` |
| DELETE | `/rest/fxr-variables/:id`                  | `variable:delete` |

Every member has `variable:list`, so every member can read the values. Owners and admins have the
write scopes. Variables are not secrets.

Design notes:

- **Table and DTOs are upstream's**: rows go into `variables` through the free
  `VariablesRepository`; request validation uses `CreateVariableRequestDto` and
  `UpdateVariableRequestDto` from `@n8n/api-types`. No fork tables or migrations.
- **Instance-wide only**: a row with no project is a global variable. Requests that name a
  project are refused, and project-scoped rows are neither listed nor changed.
- **Cache**: n8n caches the whole table under the `variables` cache key and reloads it only when
  the entry is missing. Every write here replaces that entry, so running workflows see the change
  at once. In queue mode the cache is Redis, which the main and worker processes share.
- **No audit events**: the upstream `variable-created/updated/deleted` events are not emitted.
- **Enable**: add `fxr-variables` to `N8N_ENABLED_MODULES`.
- **Frontend**: Settings → Variables (`packages/frontend/editor-ui/src/features/fxr/variables`).
  The editor loads variables for expression previews through upstream's ungated
  `GET /rest/variables` when this module is active (one condition in
  `useWorkflowInitialization.ts`).

Imports from and copies nothing in `.ee` files.
