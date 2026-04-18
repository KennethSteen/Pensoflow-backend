const express = require("express");
const path = require("path");
const bodyParser = require("body-parser");
const cors = require("cors");

const optimize = require("./calculations/optimering");

const app = express();
const PORT = process.env.PORT || 3000;

// CORS – tillad frontend på pensoflow.dk
app.use(cors({
  origin: "https://pensoflow.dk"
}));

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/optimize", (req, res) => {
  try {
    const profile = req.body;
    const result = optimize(profile);
    res.json(result);
  } catch (err) {
    console.error("Fejl i optimering:", err);
    res.status(500).json({ error: "Fejl i optimering" });
  }
});

app.listen(PORT, () => {
  console.log(`Server kører på port ${PORT}`);
});
