from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
for extension in ("js", "css"):
 old=Path(__file__).with_name(f"release-3.5.228-linking-view.{extension}").read_text()
 new=Path(__file__).with_name(f"release-3.5.229-linking-view.{extension}").read_text()
 assert s.count(old)==1, (extension, s.count(old))
 s=s.replace(old,new)
p.write_text(s)
