// Local server: npm run api  (reads the root .env)
import app from './index.js';

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`api on http://localhost:${port}`));
