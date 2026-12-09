# Job Tracker

A job-application tracker: save jobs, track each application's status, keep versioned resumes along with the exact resume sent to each job, see statistics, save postings from a Chrome extension, and get job recommendations for a chosen resume.

## Architecture

```mermaid
flowchart LR
    browser["React web app"] --> web["Vercel<br/>web app + /api proxy"]
    extension["Chrome extension<br/>Manifest V3"] --> web
    web --> api["Express API<br/>Render"]
    api --> db[("MongoDB Atlas<br/>users, jobs, GridFS files")]
    api --> gmail["Gmail API<br/>verification and reset emails"]
    api --> boards["Public job boards<br/>Greenhouse, Lever, Ashby"]
    api -.->|"optional reranking"| gemini["Gemini"]
```

| Part | Directory | Role |
| --- | --- | --- |
| Web app | `apps/web/` | React 19, Vite. Accounts, job list and details, resume library, statistics and recommendations |
| API | `apps/api/` | Express 5, MongoDB with Mongoose. Routes, controllers, services and repositories; resume files in GridFS; transactions on a replica set |
| Extension | `apps/extension/` | Chrome Manifest V3 popup, page extractor and service worker that save postings to the tracker |
| Shared | `packages/shared/` | Zod request schemas, account types and error codes used by the web app and the API |

The repository is an npm workspaces monorepo.

## Getting started

Requirements: Node.js 24 and npm. Run the commands from the repository root.

1. Install the dependencies, then copy `apps/api/.env.example` to `apps/api/.env`:

   ```bash
   npm ci
   ```

   The defaults work locally: `MONGODB_URI=mongodb://127.0.0.1:27017/job_tracker` and `WEB_ORIGIN=http://localhost:5173`. The Gmail values are needed only to send real emails, and `GEMINI_API_KEY` only for AI reranking.

2. In a first terminal, start a local single-node MongoDB replica set and keep it open. If it prints a different URI, put that URI in `MONGODB_URI`.

   ```bash
   npm run dev:db
   ```

3. In a second terminal, start the API and the web app, then open http://localhost:5173:

   ```bash
   npm run dev
   ```

4. Optional demo data: `npm run demo:seed` creates the account `demo@jobtracker.example` (local password `LocalDemo-Tracker24!`) with six sample applications.

5. Chrome extension: run `npm run build`, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `apps/extension/dist`.

## Deployment

The web app runs on Vercel, the API on Render and the database on MongoDB Atlas.

1. **Atlas:** create a free cluster and a database user with read and write access to `job_tracker`, and allow Render's outbound IP ranges.
2. **Render:** create a Blueprint from this repository (`render.yaml`). Set `MONGODB_URI`, including the database name, and `WEB_ORIGIN`, the full HTTPS origin of the Vercel site.
3. **Vercel:** from the repository root, build and publish the prebuilt output:

   ```powershell
   npm run build
   $env:RENDER_API_ORIGIN = "https://<your-render-service>.onrender.com"
   node scripts/vercel-output.mjs
   vercel deploy --prebuilt --prod
   ```

4. **Demo account:** run `npm run demo:seed` with `MONGODB_URI` and a private `DEMO_PASSWORD` of at least 16 characters.
