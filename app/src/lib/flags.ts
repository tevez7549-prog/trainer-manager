/**
 * Invite-only for now: only the Super Admin creates accounts (Admin page). The login page shows just email +
 * password, and /signup sends people back to login. Set to true to bring back sign-up and LINE / Google.
 * (Turn off "Allow new users to sign up" in Supabase Auth settings too, so the API can't be used to sign up.)
 */
export const OPEN_SIGNUP = false;
