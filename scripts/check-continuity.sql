-- Compare both reports while writes are stopped. No credentials or user data.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_database_size(current_database()) AS database_bytes;
SELECT (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM matches) AS matches,
       (SELECT count(*) FROM predictions) AS predictions,
       (SELECT count(*) FROM chats) AS chats,
       (SELECT count(*) FROM balls WHERE commentary_pending) AS pending_commentary;
SELECT m.id, m.seq, m.score, m.striker, m.non_striker,
       (SELECT count(*) FROM balls b WHERE b.match_id=m.id) AS deliveries,
       (SELECT max(b.seq) FROM balls b WHERE b.match_id=m.id) AS last_seq,
       (SELECT count(*) FROM balls b WHERE b.match_id=m.id AND
         (b.payload->>'seq')::int IS DISTINCT FROM b.seq) AS invalid_sequences,
       m.seq=0 OR EXISTS (SELECT 1 FROM balls b WHERE b.match_id=m.id
         AND b.seq=m.seq AND b.payload->'score'=m.score) AS score_matches
FROM matches m ORDER BY m.id;
COMMIT;
