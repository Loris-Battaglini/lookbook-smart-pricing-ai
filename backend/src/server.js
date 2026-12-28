import "dotenv/config";
import express from "express";
import cors from "cors";
import pricingRouter from "./routes/pricing.js";

const app = express();
const PORT = process.env.PORT || 3001;
const MAX_BODY_SIZE = process.env.MAX_BODY_SIZE || "15mb";

app.use(cors());
app.use(express.json({ limit: MAX_BODY_SIZE }));

app.use("/api", pricingRouter);

app.listen(PORT, () => {
  console.log(
    `LookBook Smart Pricing AI backend attivo su http://localhost:${PORT}`,
  );
});
