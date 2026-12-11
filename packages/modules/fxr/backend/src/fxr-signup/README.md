# fxr-signup

FXR-authored module that lets a person create their own account. It is for an environment that
cannot send invite emails and does not use `fxr-sso`, such as staging. Do not enable it in
production: production creates accounts through `fxr-sso`.

| Route                   | Auth | Purpose                                                       |
| ----------------------- | ---- | ------------------------------------------------------------- |
| `POST /rest/fxr-signup` | none | Body `{ email, firstName, lastName, password, signupCode }`.  |

The route creates a Member with a personal project. The person then signs in with the email and
password. An owner or admin changes the role in Settings → Users (`fxr-users`).

| Env                          | Meaning                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `FXR_SIGNUP_CODE`            | Code a person must enter. Sign-up is refused while it is empty |
| `FXR_SIGNUP_ALLOWED_DOMAINS` | e.g. `fxrracing.com`. Empty allows any domain                  |

The email address is not verified, so the allowed domains do not prove who a person is. The
sign-up code is the access control: give it only to the team, keep it in a Container App secret,
and change it when a person leaves. The route allows 5 requests for each IP address in a window.

The sign-in page shows "Create account" when the module is active. A person who forgets the
password asks an owner or admin for a link: Settings → Users → Copy password reset link.

Enable with `N8N_ENABLED_MODULES=…,fxr-signup`.
