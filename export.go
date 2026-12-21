package main

import (
	"archive/zip"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"
)

// export streams a zip of every session whose owner shares recordings, for the owner (OWNER_EMAILS)
// to run the detector on: per session <name>.json (meta, summary, the person's age/height/weight),
// <name>.bin (int16 LE, 6 per sample: ax ay az gx gy gz, as recordings/run_detector.mjs reads) and
// <name>.status.bin (1 byte per sample: 0 missing, 1 sample, 2 idle). Idle stretches are written as
// the band at rest (its last accel reading, no rotation) so the .bin reads right without the status
// file; missing samples are zeros. People are named by an anonymous id, never name or email.
// Anyone else gets 404, as if the route didn't exist.
func (a *api) export(w http.ResponseWriter, r *http.Request, u *user) {
	if !a.isOwner(u) {
		jsonError(w, http.StatusNotFound, "not found")
		return
	}
	var since int64
	if s := r.URL.Query().Get("since"); s != "" {
		if t, err := time.Parse("2006-01-02", s); err == nil {
			since = t.UnixMilli()
		} else if ms, err := strconv.ParseInt(s, 10, 64); err == nil {
			since = ms
		}
	}

	type item struct {
		sid       int64
		clientID  string
		meta      string
		n         int64
		startedAt int64
		anon      string
		profile   string
	}
	rows, err := a.db.QueryContext(r.Context(), `
		SELECT s.id, s.client_id, s.meta, s.n, s.started_at, u.anon_id, coalesce(p.profile, '{}')
		FROM jump_sessions s JOIN users u ON u.id = s.user_id LEFT JOIN profiles p ON p.user_id = u.id
		WHERE u.share = 1 AND s.started_at >= ?
		ORDER BY u.anon_id, s.started_at`, since)
	if err != nil {
		serverError(w, err)
		return
	}
	var items []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.sid, &it.clientID, &it.meta, &it.n, &it.startedAt, &it.anon, &it.profile); err != nil {
			rows.Close()
			serverError(w, err)
			return
		}
		items = append(items, it)
	}
	rows.Close()

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="jump-recordings-%s.zip"`, time.Now().UTC().Format("2006-01-02")))
	w.Header().Set("Cache-Control", "no-store")
	zw := zip.NewWriter(w)
	defer zw.Close()

	readme, _ := zw.Create("README.txt")
	fmt.Fprintf(readme, `Jump recordings shared to improve jump detection. Exported %s, %d sessions.

One folder per person (an anonymous id). Per session:
  <name>.json        session info and summary, plus the person's age, height and weight if they set them
  <name>.bin         int16 little-endian, 6 per sample: ax ay az gx gy gz (accRange/gyrRange in the .json)
                     idle stretches hold the band at rest (last accel, no rotation); missing samples are 0
  <name>.status.bin  1 byte per sample: 0 missing, 1 sample, 2 idle

Run the app's detector on one: node --experimental-default-type=module recordings/run_detector.mjs <folder>/<name>
`, time.Now().UTC().Format(time.RFC3339), len(items))

	for _, it := range items {
		name := it.anon + "/" + time.UnixMilli(it.startedAt).UTC().Format("2006-01-02_15-04-05") + "_" + it.clientID
		var meta map[string]any
		if json.Unmarshal([]byte(it.meta), &meta) != nil {
			meta = map[string]any{}
		}
		var prof map[string]any
		json.Unmarshal([]byte(it.profile), &prof)
		person := map[string]any{"id": it.anon}
		for _, k := range []string{"age", "heightCm", "weightKg"} {
			if v, ok := prof[k]; ok && v != nil {
				person[k] = v
			}
		}
		meta["person"] = person
		meta["format"] = "jumpband-v1"
		meta["files"] = map[string]string{"bin": "int16 LE ax ay az gx gy gz", "status": "u8 0 missing 1 sample 2 idle"}
		jf, err := zw.Create(name + ".json")
		if err != nil {
			return
		}
		enc := json.NewEncoder(jf)
		enc.SetIndent("", "  ")
		enc.Encode(meta)

		accRange, _ := meta["accRange"].(float64)
		if accRange <= 0 {
			accRange = 16
		}
		status, err := a.writeBin(r, zw, name+".bin", it.sid, it.n, int16(32768/accRange))
		if err != nil {
			return // the response has started: a broken zip is all we can signal
		}
		sf, err := zw.Create(name + ".status.bin")
		if err != nil {
			return
		}
		sf.Write(status)
	}
}

// writeBin writes one session's samples in order and answers its status bytes.
func (a *api) writeBin(r *http.Request, zw *zip.Writer, name string, sid, n int64, oneG int16) ([]byte, error) {
	bf, err := zw.Create(name)
	if err != nil {
		return nil, err
	}
	status := make([]byte, n)
	rest := [6]int16{0, 0, oneG, 0, 0, 0}
	sample := make([]byte, 12)
	writeRest := func() {
		for j := 0; j < 6; j++ {
			binary.LittleEndian.PutUint16(sample[j*2:], uint16(rest[j]))
		}
		bf.Write(sample)
	}
	zero := make([]byte, 12)
	var at int64 // next sample index to write
	fill := func(to int64) { // samples with no chunk on the server: missing
		for ; at < to && at < n; at++ {
			bf.Write(zero)
		}
	}
	rows, err := a.db.QueryContext(r.Context(), `SELECT idx, raw, status FROM chunks WHERE session_id = ? ORDER BY idx`, sid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var idx int64
		var raw, st []byte
		if err := rows.Scan(&idx, &raw, &st); err != nil {
			return nil, err
		}
		fill(idx * chunkSamples)
		for k := 0; k < len(st) && at < n; k, at = k+1, at+1 {
			status[at] = st[k]
			switch st[k] {
			case 1:
				s := raw[k*12 : k*12+12]
				bf.Write(s)
				for j := 0; j < 3; j++ {
					rest[j] = int16(binary.LittleEndian.Uint16(s[j*2:]))
				}
			case 2:
				writeRest()
			default:
				bf.Write(zero)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	fill(n)
	return status, nil
}
