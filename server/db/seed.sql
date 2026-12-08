-- Sample data for development.
--
-- This starts with TRUNCATE. That is correct on your laptop and catastrophic
-- against the database your live demo depends on. Check which DATABASE_URL is
-- loaded before you run it.

TRUNCATE TABLE reviews RESTART IDENTITY CASCADE;
TRUNCATE TABLE media RESTART IDENTITY CASCADE;

INSERT INTO media (title, type, year, synopsis) VALUES
  ('Breaking Bad', 'tv', 2008, 'A high school chemistry teacher diagnosed with terminal cancer turns to manufacturing and selling methamphetamine to secure his family''s future.'),
  ('The Hunger Games: Sunrise on the Reaping', 'movie', 2026, 'Set 24 years before the original trilogy, young Haymitch Abernathy is reaped to compete in the brutal 50th Hunger Games.'),
  ('Interstellar', 'movie', 2014, 'A team of explorers travels through a wormhole in space in an attempt to ensure humanity''s survival as Earth becomes uninhabitable.'),
  ('Project Hail Mary', 'movie', 2026, 'An astronaut wakes up from a coma on a spaceship with amnesia and must piece together his mission to save Earth from a dying sun.'),
  ('Avengers: Doomsday', 'movie', 2026, 'Earth''s mightiest heroes unite to face a catastrophic multiversal threat led by Victor von Doom.');

-- media_id values assume the inserts above ran in order, starting at 1
-- (RESTART IDENTITY guarantees that on a fresh seed).
INSERT INTO reviews (media_id, reviewer_name, rating, thoughts, watched_at) VALUES
  (1, 'Priya', 5, 'Tense, funny, and it hurts in the right places.', CURRENT_DATE - INTERVAL '30 days'),
  (1, 'Jordan', 4, 'Season one is a lot of yelling, but the kitchen scenes are great.', CURRENT_DATE - INTERVAL '12 days'),
  (1, 'Sam', 3, 'Not for me. The stress is relentless.', CURRENT_DATE - INTERVAL '4 days'),
  (2, 'Maya', 5, 'Villeneuve sticks the landing. Best sequel in years.', CURRENT_DATE - INTERVAL '20 days'),
  (2, 'Leo', 4, 'Gorgeous, a little long, worth the cinema seat.', CURRENT_DATE - INTERVAL '8 days'),
  (3, 'Jordan', 4, 'The twist episode wrecked me.', CURRENT_DATE - INTERVAL '60 days'),
  (3, 'Sam', 5, 'Rewatched after season two. It holds up even better.', CURRENT_DATE - INTERVAL '3 days'),
  (4, 'Leo', 2, 'Strange for the sake of strange.', CURRENT_DATE - INTERVAL '15 days'),
  (5, 'Maya', 2, 'The chemistry is there, the script is not.', CURRENT_DATE - INTERVAL '25 days'),
  (5, 'Priya', 3, 'Fine as a summer watch.', CURRENT_DATE - INTERVAL '5 days');