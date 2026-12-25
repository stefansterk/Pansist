/** De maker van de app. De echte afscherming gebeurt in de database (functie is_app_admin), dit is alleen voor de weergave. */
export const APP_ADMIN_EMAIL = 'stefansterk@outlook.com';
export const isAppAdmin = (email: string | null | undefined) => (email ?? '').toLowerCase() === APP_ADMIN_EMAIL;
