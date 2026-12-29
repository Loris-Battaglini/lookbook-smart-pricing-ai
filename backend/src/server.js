import "dotenv/config";
import express from "express";
import cors from "cors";
import pricingRouter from "./routes/pricing.js";

const app = express();
app.disable("x-powered-by");

const PORT = process.env.PORT || 3001;
const MAX_BODY_SIZE = process.env.MAX_BODY_SIZE || "15mb";
const allowedOrigins = new Set(
  (process.env.CORS_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin non consentita dal CORS."));
    },
  }),
);
app.use(express.json({ limit: MAX_BODY_SIZE }));

app.use("/api", pricingRouter);

app.listen(PORT, () => {
  console.log(
    `LookBook Smart Pricing AI backend attivo su http://localhost:${PORT}`,
  );
});
