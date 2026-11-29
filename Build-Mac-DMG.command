#!/bin/bash
cd "$(dirname "$0")"
if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi
echo "Building TableCraft Apple (.dmg) installer in release/ ..."
npm run dist:mac
echo "Done! Opening release folder..."
open release
