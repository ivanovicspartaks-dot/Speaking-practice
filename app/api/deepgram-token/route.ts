export async function POST() {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "Transcription service is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const response = await fetch("https://api.deepgram.com/v1/auth/grant", {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl_seconds: 60 }),
      cache: "no-store",
    });

    if (!response.ok) {
      const details = await response.json().catch(() => ({})) as { err_msg?: string; message?: string; err_code?: string };
      const message = details.err_msg || details.message || (response.status === 401 ? "The Deepgram API key is invalid." : response.status === 403 ? "The Deepgram API key lacks permission to create live-caption tokens. It needs Member-level access." : "Deepgram could not issue a live-caption token.");
      return Response.json({ error: message, code: details.err_code || "DEEPGRAM_AUTH_ERROR" }, { status: response.status === 401 || response.status === 403 ? 502 : 503, headers: { "Cache-Control": "no-store" } });
    }

    const data = await response.json() as { access_token?: string };
    if (!data.access_token) {
      return Response.json({ error: "The transcription service returned no access token." }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }

    return Response.json({ token: data.access_token }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The transcription service is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
