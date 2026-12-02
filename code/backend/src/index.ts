import express, { Request, Response } from "express";
import cors from "cors";
import { config } from "./config";
import authRouter from "./routes/auth.routes";
import locationRouter from "./routes/location.routes";
import passengerRouter from "./routes/passenger.routes";
import driverRouter from "./routes/driver.routes";
import evaluationRouter from "./routes/evaluation.routes";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler";
import { responseTimeMiddleware } from "./middleware/metrics.middleware";

const app = express();

app.use(responseTimeMiddleware);

const allowedOrigins = config.corsOrigin
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""));
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/$/, "");
      if (allowedOrigins.includes("*") || allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(
        new Error(`CORS policy does not allow access from origin: ${origin}`),
      );
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    message: "UberLite Backend running",
  });
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: config.nodeEnv,
  });
});

app.use("/api/auth", authRouter);
app.use("/api/location", locationRouter);
app.use("/api/passenger", passengerRouter);
app.use("/api/driver", driverRouter);
app.use("/api/evaluation", evaluationRouter);

app.use(notFoundHandler);

app.use(errorHandler);

if (!process.env.VERCEL) {
  app.listen(config.port, () => {
    console.log(
      `UberLite backend server running on http://localhost:${config.port} [${config.nodeEnv}]`,
    );
  });
}

export default app;
