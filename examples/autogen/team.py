"""AutoGen 두 에이전트 협상 예제, MAG 연결 (C-19-17, DM-135 ~ 137).

평범한 AutoGen 코드에 MAG 를 붙일 때 바뀌는 줄은 세 줄이다 (아래 "MAG ①②③") : 주소, 헤더, 관측 호출.
에이전트에게 발화 끝 두 줄 (쟁점 · 합의) 을 쓰게 하는 SIGNAL_RULE 은 판정이 읽을 근거다 (mag_observe.py).

    python team.py            교착 대화 (판매자 · 구매자가 서로 양보하지 않음) : 5 번째 발화 뒤 STOP
    python team.py normal     정상 대화 (서로 양보해 합의가 늘어남)

환경 변수 : LLM_API_KEY (프로젝트 제공자의 LLM 키), MAG_API_KEY (MAG 키 gk_…),
LLM_MODEL (기본 glm-5.3-flash), MAG=off 이면 MAG 를 거치지 않는 원래 코드 (LLM_BASE_URL 필요).
"""
import asyncio
import logging
import os
import sys
import uuid

from autogen_agentchat.agents import AssistantAgent
from autogen_agentchat.conditions import MaxMessageTermination, TextMentionTermination
from autogen_agentchat.teams import RoundRobinGroupChat
from autogen_ext.models.openai import OpenAIChatCompletionClient

from mag_observe import SIGNAL_RULE, MagObserver, guardrail_stop
from negotiation import ROLES, TASK

# AutoGen 은 403 으로 팀이 멈출 때 자체 오류 기록 (Traceback) 을 남긴다. 그 뜻은 아래 run() 이 [MAG] 줄로 출력하므로
# AutoGen 로거만 조용히 한다. MAG 의 STOP 이 아닌 오류는 run() 이 그대로 올린다.
for name in ("autogen_core", "autogen_agentchat"):
    logging.getLogger(name).setLevel(logging.CRITICAL)

MAG = os.environ.get("MAG", "on") != "off"
MAG_URL = os.environ.get("MAG_URL", "https://mag.ai.kr")
MODEL = os.environ.get("LLM_MODEL", "glm-5.3-flash")
# OpenAI 모델이 아니면 AutoGen 이 모델 정보를 모르므로 직접 적는다.
MODEL_INFO = {"vision": False, "function_calling": False, "json_output": False,
              "structured_output": False, "family": "unknown"}


def make_client(session, **extra):
    return OpenAIChatCompletionClient(
        model=MODEL,
        api_key=os.environ["LLM_API_KEY"],
        base_url=MAG_URL + "/v1" if MAG else os.environ["LLM_BASE_URL"],                       # MAG ① 주소
        default_headers={"X-Guardrail-Key": os.environ["MAG_API_KEY"], "X-Guardrail-Session": session}
        if MAG else None,                                                                        # MAG ② 헤더
        model_info=MODEL_INFO,
        max_retries=0,  # 다시 보낸 요청도 MAG 에서는 새 차례로 센다 : 관측의 차례 번호가 어긋나지 않게
        **extra)


def make_team(client, kind="stall", max_messages=12):
    agents = [AssistantAgent(name, model_client=client, system_message=text + SIGNAL_RULE)
              for name, text in ROLES[kind].items()]
    stop = MaxMessageTermination(max_messages) | TextMentionTermination("거래 성사")
    return RoundRobinGroupChat(agents, termination_condition=stop)


async def run(team, mag_observe, task, out=print):
    """팀을 끝까지 돌린다. MAG 가 STOP 뒤 요청을 막으면 (403) 원인 문장을 출력하고 그 error 를 돌려준다."""
    try:
        async for message in team.run_stream(task=task):
            if getattr(message, "source", None):
                out(f"[{message.source}] {message.content}")
            mag_observe(message)                                                                 # MAG ③ 관측
    except Exception as error:
        stop = guardrail_stop(error)
        if stop is None:
            raise
        out(f"[MAG] 차단 (403) : step {stop.get('stop_step')} 의 STOP 뒤라 모델 요청을 보내지 않았습니다.")
        out(f"[MAG] 원인 : {stop.get('message')}")
        return stop
    return None


async def main(kind):
    session = "autogen-" + uuid.uuid4().hex[:12]
    if MAG:
        print("MAG 세션 :", session)
    client = make_client(session)
    try:
        await run(make_team(client, kind), MagObserver(session, enabled=MAG), TASK)
    finally:
        await client.close()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "stall"))
