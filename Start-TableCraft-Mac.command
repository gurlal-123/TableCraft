#!/bin/bash
cd "$(dirname "$0")"
if [ ! -d "node_modules" ]; then
  echo "Installing TableCraft dependencies for first run..."
  npm install
fi
if [ ! -f "dist/index.html" ]; then
  echo "Building TableCraft frontend..."
  npm run build
fi
echo "Starting TableCraft Local Server on http://localhost:3000 ..."
(sleep 2 && open "http://localhost:3000") &
NODE_ENV=production npm start
