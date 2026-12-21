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
      return Response.json({ error: "Could not authorise the transcription service." }, { status: response.status === 401 || response.status === 403 ? 502 : 503, headers: { "Cache-Control": "no-store" } });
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
