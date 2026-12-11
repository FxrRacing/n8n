# fxr-users

FXR-authored module that lets an instance owner or admin change a user between Member and Admin
from Settings → Users.

| Route                            | Scope             | Purpose                                 |
| -------------------------------- | ----------------- | --------------------------------------- |
| `PATCH /rest/fxr-users/:id/role` | `user:changeRole` | Body `{ newRoleName }`. Member or Admin |

The n8n server applies the change and its rules: the owner's role cannot change, a user cannot
change their own role, and a role that an identity provider manages cannot change. The module
reaches the server through `FxrUserRoleChanger`, which the server registers in its module
manifest.

The roles store marks the Admin role as available and the users store sends the change to this
route when the module is active. Chat user and custom instance roles stay with the upstream
endpoint.

Enable with `N8N_ENABLED_MODULES=…,fxr-users`.
