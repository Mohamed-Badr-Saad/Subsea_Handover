/* Subsea Control Handover - connection settings.
   Only the project URL and the PUBLISHABLE (anon) key belong here: both are
   meant to be public. NEVER put the database password or a secret/service key here.

   Fill these three from your NEW Supabase project
   (Project Settings -> API):
     supabaseUrl  = Project URL
     supabaseKey  = the "publishable"/anon key
   And, for phone notifications, the VAPID PUBLIC key you generate (see SETUP.md).
*/
window.SUBSEA_CONFIG = {
  supabaseUrl: "https://ixsmimefzodehvtwokpi.supabase.co",
  supabaseKey: "sb_publishable_xdDY_P8Eq6QM_7ds2TuoAg_ikO4afca",
  // Logins are private addresses "staff-<staff id>@<loginDomain>". No mail is
  // ever sent to them ("Confirm email" is switched off in Supabase).
  loginDomain: "subsea-handover.app",
  // Web Push VAPID PUBLIC key (base64url). Leave blank to disable phone push.
  vapidPublicKey: "BKKAAxBZN_ZU90ty8mUWLadnK99X0dLHXSr1cDlPc-F-sP0TanmDlvZ50XFDEMdhFtBeTsjMMPd8hF7iPIiJOHw"
};
