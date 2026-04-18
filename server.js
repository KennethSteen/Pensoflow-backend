const express = require("express");
const path = require("path");
const bodyParser = require("body-parser");

const optimize = require("./calculations/optimering");

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(bodyParser.json());

// Frontend (public folder) – bruges ikke på Render, men gør ikke skade
app.use(express.static(path.join(__dirname, "public")));

// API endpoint til optimering
app.post("/api/optimize", (req, res) => {
  try {
    const profile = req.body;  // ← Brug input direkte
    const result = optimize(profile);

    res.json(result);
  } catch (err) {
    console.error("Fejl i optimering:", err);
    res.status(500).json({ error: "Fejl i optimering" });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Server kører på port ${PORT}`);
});
