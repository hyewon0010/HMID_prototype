const API_KEY = process.env.BAZE_API_KEY || process.env.GEMINI_API_KEY;
const BASE_URL = 'https://factchat-cloud.mindlogic.ai/v1/gateway';
const MODEL = 'gemini-3.8-flash';

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const { type, payload } = JSON.parse(event.body || '{}');
  const langName = { ko: '한국어', en: 'English', vi: 'Tiếng Việt' }[payload?.lang] || '한국어';

  let prompt = '';
  if (type === 'meeting_update') {
    prompt = `다음은 진행 중인 회의 발화 기록입니다.\n${payload.transcript}\n\n반드시 아래 JSON 형식으로만 응답하세요. decided와 open은 각각 핵심만 최대 2개씩, 아주 짧게 작성하세요.\n{\n  "flow": "현재 회의 흐름을 ${langName}로 한 문장(30자 이내) 요약",\n  "decided": [{ "title": "짧은 제목(${langName})", "text": "짧은 한 문장(${langName})" }],\n  "open": [{ "title": "논의 주제(${langName})", "text": "짧은 한 문장(${langName})" }]\n}`;
  } else if (type === 'word_info') {
    prompt = `회의 중 등장한 단어 "${payload.word}"를 설명해 주세요. (참고 문맥: "${payload.context || ''}")\n반드시 아래 JSON 형식으로만 응답하세요.\n{\n  "word": "${payload.word}",\n  "translated": "${langName} 번역 단어",\n  "koDef": "한국어 쉬운 뜻(1문장)",\n  "langDef": "${langName} 쉬운 뜻(1문장)",\n  "example": "회의에서 쓸 법한 짧은 한국어 예문(1문장)"\n}`;
  } else if (type === 'question') {
    prompt = `외국인 팀원이 회의 중 "${payload.word}"라는 단어를 이해하지 못해 질문하려 합니다. (문맥: "${payload.context || ''}")\n반드시 아래 JSON 형식으로만 응답하세요.\n{\n  "ko": "자연스러운 한국어 질문 1문장 (예: OOO은 어떤 의미인가요?)",\n  "translated": "위 질문의 ${langName} 번역",\n  "pron": "위 한국어 질문의 로마자(${langName} 화자가 읽기 쉬운) 발음"\n}`;
  } else if (type === 'translate') {
    prompt = `다음 문장을 ${payload.from}에서 ${payload.to}로 자연스럽게 번역하세요.\n문장: "${payload.text}"\n반드시 아래 JSON 형식으로만 응답하세요.\n{\n  "result": "번역된 문장",\n  "pron": "도착 언어가 한국어일 때만 로마자 발음 표기, 아니면 빈 문자열"\n}`;
  } else {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid type' }) };
  }

  const fastTypes = ['word_info', 'translate'];
  const primaryModel = fastTypes.includes(type) ? 'gemini-3.5-flash-lite' : MODEL;

  const callGateway = (modelName) => fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`
    },
    body: JSON.stringify({
      model: modelName,
      messages: [
        { role: 'system', content: 'Reply with compact valid JSON only. Keep definitions under 15 words.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.2,
      max_tokens: 2048
    })
  });

  try {
    let response = await callGateway(primaryModel);
    if (!response.ok && primaryModel !== MODEL) {
      response = await callGateway(MODEL);
    }

    const raw = await response.json();
    if (!response.ok) {
      return { statusCode: 500, body: JSON.stringify({ error: raw }) };
    }

    const text = raw.choices?.[0]?.message?.content || '';
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('JSON 형식 아님');

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(JSON.parse(match[0]))
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: 'API 호출 실패' }) };
  }
};