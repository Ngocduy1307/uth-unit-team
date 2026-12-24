from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.testclient import TestClient
from app.multipart_auth import MultipartAuthMiddleware

def test_multipart_auth_runs_before_file_parser_and_uses_exact_body():
    app=FastAPI()
    seen=[]
    async def authenticate(request):
        body=await request.body()
        seen.append(body)
        if request.headers.get("x-test")!="yes":
            raise HTTPException(401,"Invalid signature")
        request.state.internal_service_authenticated=True
    app.add_middleware(MultipartAuthMiddleware,authenticator=authenticate,max_request_bytes=1000)
    @app.post("/api/v1/upload")
    async def upload(file: UploadFile=File(...)):
        return {"file":(await file.read()).decode()}
    with TestClient(app) as client:
        request=client.build_request("POST","/api/v1/upload",files={"file":("test.txt",b"payload")},headers={"x-test":"yes"})
        original=request.read()
        result=client.send(request)
        assert result.status_code==200 and result.json()=={"file":"payload"}
        assert seen==[original]
        assert client.post("/api/v1/upload",files={"file":("test.txt",b"a")}).status_code==401
        assert client.post("/api/v1/upload",files={"file":("large.txt",b"x"*1000)},headers={"x-test":"yes"}).status_code==413
