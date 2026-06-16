import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = createServer(app);

  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  const basePort = Number(process.env.PORT || 3000);

  const tryListen = (port: number) => {
    server.removeAllListeners("error");
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" && port < basePort + 20) {
        console.warn(`Port ${port} is busy, trying ${port + 1}...`);
        tryListen(port + 1);
        return;
      }

      console.error(error);
      process.exit(1);
    });

    server.listen(port, () => {
      console.log(`Server running on http://localhost:${port}/`);
    });
  };

  tryListen(basePort);
}

startServer().catch(console.error);
