"""Snapshot a fresh, verified SQLite fixture into an otherwise empty CI-only database before the test server starts."""
import json,os,pathlib,re,sqlite3,subprocess,sys
kind=sys.argv[1]
choices={"insights":("approved-sales-insights.ts","native-sales-insights.db","sales-138.json","zylod-saved-register-")}
script,filename,marker,prefix=choices[kind]
assert os.environ.get("DATABASE_URL")=="file:../db/"+filename and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
p=subprocess.run(["bun","scripts/qa/"+script],check=True,capture_output=True,text=True)
match=re.search(r'^Disposable fixture: (/tmp/'+re.escape(prefix)+r'[\w-]+)$',p.stdout,re.M);assert match
base=pathlib.Path(match[1]);assert base.resolve(strict=True)==base and (base/marker).is_file()
src=(base/"fixture.sqlite").resolve(strict=True);dest=(pathlib.Path("db")/filename).resolve(strict=True)
with sqlite3.connect("file:"+str(src)+"?mode=ro",uri=True) as a,sqlite3.connect(dest) as b:
 assert b.execute("select count(*) from users").fetchone()==(0,) and a.execute("pragma integrity_check").fetchone()==("ok",)
 a.backup(b);assert b.execute("pragma integrity_check").fetchone()==("ok",)
 assert a.execute("select count(*) from subOrders").fetchone()==b.execute("select count(*) from subOrders").fetchone()
print("Prepared isolated",kind,"source snapshot, not a production database.")
