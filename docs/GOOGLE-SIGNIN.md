# Google Drive backup: client ID setup

The client ID is a public value. It is not a secret, but keep your client secret (you will not need one) out of the code.

1. Go to console.cloud.google.com and create a new project.
2. Open APIs and Services, then Library. Search for "Google Drive API" and press Enable.
3. Open OAuth consent screen. Choose External, fill in the app name and your email, and keep the publishing status on Testing.
4. Under Scopes, add `https://www.googleapis.com/auth/drive.appdata`. Nothing else is needed.
5. Under Test users, add the Google accounts that will use the backup (including your own).
6. Open Credentials, then Create credentials, then OAuth client ID. Choose Web application.
7. Under Authorised JavaScript origins add `http://localhost:5173` and your production domain (for example `https://learn.example.com`).
8. Press Create and copy the Client ID (it ends in `.apps.googleusercontent.com`).
9. In the project folder create or open `.env.local` and add this line: `VITE_GOOGLE_CLIENT_ID=your-client-id-here`
10. Restart the dev server. Settings now shows the Google Drive backup buttons.

For the production build, set the same `VITE_GOOGLE_CLIENT_ID` before building.
