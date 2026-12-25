import express from "express";
import http from "http";
import { Server } from "socket.io";
import path from "path";
import { fileURLToPath } from "url";
import axios from "axios";
import cors from "cors";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors({ origin: "*" }));
app.use(express.json());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

const rooms = new Map();

const removeUserFromRoom = (roomId, socketId) => {
  const room = rooms.get(roomId);
  if (!room) return;
  room.delete(socketId);
  if (room.size === 0) {
    rooms.delete(roomId);
  } else {
    io.to(roomId).emit("userJoined", Array.from(room.values()));
  }
};

io.on("connection", (socket) => {
  console.log("User Connected", socket.id);

  let currentRoom = null;

  socket.on("join", ({ roomId, userName }) => {
    const trimmedRoomId = roomId?.trim();
    const trimmedUserName = userName?.trim();
    if (!trimmedRoomId || !trimmedUserName) return;

    if (currentRoom) {
      socket.leave(currentRoom);
      removeUserFromRoom(currentRoom, socket.id);
    }

    currentRoom = trimmedRoomId;
    socket.join(currentRoom);

    if (!rooms.has(currentRoom)) {
      rooms.set(currentRoom, new Map());
    }

    rooms.get(currentRoom).set(socket.id, trimmedUserName);

    io.to(currentRoom).emit("userJoined", Array.from(rooms.get(currentRoom).values()));
  });

  socket.on("codeChange", ({ roomId, code }) => {
    if (!roomId) return;
    socket.to(roomId).emit("codeUpdate", code);
  });

  socket.on("leaveRoom", () => {
    if (currentRoom) {
      socket.leave(currentRoom);
      removeUserFromRoom(currentRoom, socket.id);
      currentRoom = null;
    }
  });

  socket.on("typing", ({ roomId, userName }) => {
    if (!roomId || !userName) return;
    socket.to(roomId).emit("userTyping", userName);
  });

  socket.on("languageChange", ({ roomId, language }) => {
    if (!roomId || !language) return;
    io.to(roomId).emit("languageUpdate", language);
  });

  socket.on("disconnect", () => {
    if (currentRoom) {
      removeUserFromRoom(currentRoom, socket.id);
      currentRoom = null;
    }
    console.log("User Disconnected", socket.id);
  });
});

// Run Code Endpoint
app.post("/run-code", async (req, res) => {
  const { code, language } = req.body ?? {};
  if (!language || typeof language !== "string" || typeof code !== "string") {
    return res.status(400).json({ error: "Both language and code are required" });
  }

  try {
    const response = await axios.post(
      "https://emkc.org/api/v2/piston/execute",
      {
        language,
        version: "*",
        files: [
          {
            name: "Main",
            content: code,
          },
        ],
      },
      {
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
    const { compile, run } = response.data ?? {};
    const output =
      compile?.stderr || run?.output || run?.stderr || "No output";
    res.json({ output });
  } catch (error) {
    console.error("Error running code:", error?.response?.data || error.message);
    res.status(500).json({
      error: "Failed to run code",
      details: error?.response?.data || error.message,
    });
  }
});

const port = process.env.PORT || 5000;

// for deployment purposes
const frontendDist = path.join(__dirname, "..", "frontend", "dist");

app.use(express.static(frontendDist));

app.get("*", (req, res) => {
  res.sendFile(path.join(frontendDist, "index.html"));
});

server.listen(port, () => {
  console.log(`server is working on port ${port}`);
});
