# Match My Movie

An iPhone web app (PWA) for finding movies and TV shows to watch.

- **Home**: your top pick with its trailer autoplaying (muted, tap the speaker to unmute), plus rows of picks for you.
- **Surprise**: a swipe deck. Right = watchlist, left = skip, up = seen it (rate it). The top card's trailer autoplays.
- **Search**: any movie or TV show.
- **Watchlist**: To watch, and Watched with your Awful / Bad / Okay / Decent / Great ratings.

Recommendations come from your ratings: Decent/Great titles seed TMDB's recommendation graph, Awful/Bad push similar titles down, and a genre-taste score built from every rating and swipe ranks the result.

## Keys (free)
- TMDB: https://www.themoviedb.org/settings/api (required: titles, trailers, recommendations, where to watch)
- OMDb: https://www.omdbapi.com/apikey.aspx (optional: Rotten Tomatoes, IMDb and Metacritic scores)

Keys are pasted into the app on first launch and stored only on your phone.

## Install on iPhone
Open the site in Safari → Share → Add to Home Screen.

No build step: plain HTML, CSS and JS. Serve the folder with any static host (e.g. GitHub Pages).

This product uses the TMDB API but is not endorsed or certified by TMDB.
