import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const PORT = Number(process.env.PORT) || 3000;

const app = express();

// Serve html5-qrcode locally during local preview
app.get("/vendor/html5-qrcode.min.js", (req, res) => {
  res.sendFile(path.join(ROOT_DIR, "node_modules", "html5-qrcode", "html5-qrcode.min.js"));
});

// Serve html2canvas locally during local preview
app.get("/vendor/html2canvas.js", (req, res) => {
  res.sendFile(path.join(ROOT_DIR, "node_modules", "html2canvas", "dist", "html2canvas.js"));
});

app.get("/vendor/html2canvas.min.js", (req, res) => {
  res.sendFile(path.join(ROOT_DIR, "node_modules", "html2canvas", "dist", "html2canvas.min.js"));
});

app.use(express.static(PUBLIC_DIR));

app.get(["/login", "/login.html"], (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "login.html"));
});

app.get(["/admin", "/admin.html"], (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "admin.html"));
});

app.get(["/customer", "/customer.html", "/member", "/member.html"], (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "customer.html"));
});

app.listen(PORT, () => {
  console.log(`Up To You Membership Server running on http://localhost:${PORT}`);
});
