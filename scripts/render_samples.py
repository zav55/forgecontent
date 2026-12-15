import asyncio
from playwright.async_api import async_playwright
CSS="""*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1350px;background:#000;font-family:Inter,Helvetica,Arial,sans-serif;display:flex;align-items:center;padding:0 110px}
.av{width:118px;height:118px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:44px}
.top{display:flex;align-items:center;gap:30px;margin-bottom:44px}
.n{color:#fff;font-weight:700;font-size:44px}.h{color:#8b8b8b;font-size:36px;margin-top:4px}
.q{color:#fff;font-size:52px;line-height:1.36;font-weight:400}"""
pages=[
("1_audience_to_income","Audience to Income","@audiencetoincome","AI","#E2572B","Followers don't pay your bills. A product they trust does. Build the thing your audience keeps asking you about."),
("2_side_hustle_files","Side Hustle Files","@sidehustlefiles","SH","#2F8F5B","Nobody quit their job because of one good idea. They quit because they kept showing up for the idea after work."),
("3_ai_tool_drop","AI Tool Drop","@aitooldrop","AT","#0E9FB8","AI will not take your job. The person who learned it while you were scrolling will."),
("4_wealth_discipline","Wealth Discipline","@wealthdiscipline","WD","#A88437","You don't have a money problem. You have a discipline problem that shows up in your bank account."),
("5_built_from_zero","Built From Zero","@builtfromzero","BZ","#7b5cf6","Starting from zero isn't a disadvantage. It means everything you build from here is proof."),
]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
        pg=await b.new_page(viewport={"width":1080,"height":1350})
        for f,n,h,i,c,q in pages:
            await pg.set_content(f"<html><head><style>{CSS}</style></head><body><div><div class='top'><div class='av' style='background:{c}'>{i}</div><div><div class='n'>{n}</div><div class='h'>{h}</div></div></div><div class='q'>{q}</div></div></body></html>")
            await pg.screenshot(path=f"tweet_{f}.png")
        await b.close()
asyncio.run(main())
