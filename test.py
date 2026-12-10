from openrouter import OpenRouter
import os

with OpenRouter(api_key=os.getenv("openrouter_key")) as client:
    response = client.chat.send(
        model="nvidia/nemotron-3-ultra-550b-a55b:free",
        messages=[
            {"role": "user", "content": "how is baseten inference providing so much throughput?"}
        ],
    )

    print(response.choices[0].message.content)

