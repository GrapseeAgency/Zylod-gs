"""The form keeps the buyer's draft across a real competing same-field change. No live data."""
from urllib.request import Request,urlopen
import json,os,uuid,time
def verify_identity(d,h,tap,pic,headers):
 assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and os.environ["DATABASE_URL"]=="file:../db/native-owner-profile.db"
 def req(method="GET",body=None):
  hdr=dict(headers)
  if body is not None:hdr.update({"Content-Type":"application/json","Idempotency-Key":str(uuid.uuid4())})
  with urlopen(Request("http://127.0.0.1:3000/api/profile/identity",method=method,headers=hdr,data=None if body is None else json.dumps(body).encode()),timeout=12) as res:return json.load(res)["data"]
 def enter(id,text):
  h.tap(d.revealid(id));h.adb("shell","input","keyevent",123);h.adb("shell","input","keyevent",*([67]*45));h.adb("shell","input","text",text)
  if "mInputShown=true" in h.adb("shell","dumpsys","input_method").decode(errors="ignore"):h.adb("shell","input","keyevent",4)
 basis=req();assert basis["role"]=="buyer";old=basis["values"]["fullName"]
 tap("owner-route-edit-profile");d.revealid("identity-details");pic("089-profile-edit");tap("identity-details");enter("identity-fullName","ReviewedNativeName");pic("089-01-masked-contact");tap("auth-primary-action");d.revealid("identity-review");assert req()["values"]["fullName"]==old;pic("089-02-only-changed-name")
 # Distinct login, same real buyer; the Android device must never overwrite this newer edit silently.
 req("PATCH",dict(ownerId=basis["ownerId"],changes={"fullName":dict(expected=old,value="CompetingName")},acceptSupplierVerificationReview=False))
 tap("auth-primary-action");d.revealid("identity-conflict");d.revealtext("CompetingName");d.revealtext("ReviewedNativeName");assert req()["values"]["fullName"]=="CompetingName";pic("089-stale-draft-preserved")
 tap("auth-primary-action");d.revealid("identity-fullName");tap("auth-primary-action");d.revealid("identity-review");tap("auth-primary-action");d.revealid("identity-receipt");assert req()["values"]["fullName"]=="ReviewedNativeName";pic("089-original-saved")
 tap("auth-primary-action");d.revealid("identity-details");h.adb("shell","input","keyevent",4);tap("owner-route-business-profile");d.revealid("identity-documents");pic("099-own-buyer-business")
 tap("identity-documents");d.revealid("identity-tax");pic("099-02-restricted-documents");h.adb("shell","input","keyevent",4);tap("identity-details");enter("identity-businessName","FixtureBusiness");tap("identity-type-wholesaler");pic("099-01-business-identity");tap("auth-primary-action");d.revealid("identity-review");assert req()["values"]["businessName"]!="FixtureBusiness"
 tap("auth-primary-action");d.revealid("identity-receipt");updated=req();assert updated["values"]["fullName"]=="ReviewedNativeName" and updated["values"]["businessName"]=="FixtureBusiness" and updated["values"]["businessType"]=="wholesaler";pic("099-reviewed-business-saved")
 tap("auth-primary-action");d.revealid("identity-details");h.adb("shell","input","keyevent",4);d.revealid("profile-summary")
