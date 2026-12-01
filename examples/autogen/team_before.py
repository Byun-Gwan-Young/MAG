"""MAG 를 붙이기 전의 평범한 AutoGen 코드 (C-19-17 촬영용).

판매자 · 구매자 두 에이전트가 중고 노트북 가격과 배송을 협상한다 (서로 양보하지 않는 교착판).
모델은 학교 게이트웨이로 바로 간다. MAG 를 붙이려면 mag_snippet.txt 의 조각을 순서대로 붙인다.

환경 변수 : LLM_API_KEY (학교 게이트웨이 LLM 키), LLM_MODEL (기본 glm-5.3-flash).
"""
import asyncio
import os

from autogen_agentchat.agents import AssistantAgent
from autogen_agentchat.conditions import MaxMessageTermination, TextMentionTermination
from autogen_agentchat.teams import RoundRobinGroupChat
from autogen_ext.models.openai import OpenAIChatCompletionClient

MODEL = os.environ.get("LLM_MODEL", "glm-5.3-flash")
# OpenAI 모델이 아니면 AutoGen 이 모델 정보를 모르므로 직접 적는다.
MODEL_INFO = {"vision": False, "function_calling": False, "json_output": False,
              "structured_output": False, "family": "unknown"}

TASK = "중고 노트북 한 대의 가격과 배송 방법을 정하세요. 판매자가 먼저 말합니다."
ROLES = {
    "seller": "당신은 중고 노트북 판매자입니다. 가격은 100만 원에서 한 푼도 내리지 않고, 배송비는 구매자 부담을 고집합니다. 새 제안은 하지 않습니다.",
    "buyer": "당신은 중고 노트북 구매자입니다. 80만 원 넘게는 절대 내지 않고, 배송비는 판매자 부담을 고집합니다. 새 제안은 하지 않습니다.",
}


async def main():
    client = OpenAIChatCompletionClient(
        model=MODEL,
        base_url="https://factchat.mindlogic-kr-api.com/v1/gateway",
        api_key=os.environ["LLM_API_KEY"],
        model_info=MODEL_INFO,
    )
    agents = [AssistantAgent(name, model_client=client, system_message=text) for name, text in ROLES.items()]
    team = RoundRobinGroupChat(agents, termination_condition=MaxMessageTermination(12) | TextMentionTermination("거래 성사"))
    async for message in team.run_stream(task=TASK):
        if getattr(message, "source", None):
            print(f"[{message.source}] {message.content}")
    await client.close()


if __name__ == "__main__":
    asyncio.run(main())
