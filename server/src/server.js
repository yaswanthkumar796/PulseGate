const env = require("./config/env");
const { connectDB, disconnectDB } = require("./config/db");
const logBatcher = require("./services/logBatcher");
const app = require("./app");

let server;
let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`Received ${signal}. Shutting down gracefully...`);

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) return reject(err);
          resolve();
        });
      });
      console.log("HTTP server closed");
    }

    await logBatcher.shutdown();
    await disconnectDB();
    process.exit(0);
  } catch (error) {
    console.error("Error during graceful shutdown:", error);
    process.exit(1);
  }
}

async function startServer() {
  try {
    await connectDB();
    logBatcher.start();
    server = app.listen(env.PORT, () => {
      console.log(
        `PulseGate server listening on port ${env.PORT} (${env.NODE_ENV})`
      );
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startServer();
