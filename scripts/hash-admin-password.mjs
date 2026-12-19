import { stdin, stdout } from "node:process";
import { hashPassword, isValidPassword } from "../api/workflow-domain.js";

if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
  throw new Error("Run this script in an interactive terminal so the password is not echoed.");
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
    };
    const onData = chunk => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Password entry cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " " && character !== "\u007f") {
          value += character;
        }
      }
    };
    stdin.on("data", onData);
  });
}

const password = await readHidden("Admin password (12-200 characters): ");
if (!isValidPassword(password)) throw new Error("The password must contain 12 to 200 characters.");
stdout.write(`${await hashPassword(password)}\n`);
