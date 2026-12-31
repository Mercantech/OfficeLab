"""Contract checks with a standalone FastAPI app, no production identity or socket."""
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import network as n


class AccessTests(unittest.TestCase):
    def setUp(self):
        self.api = FastAPI()
        self.api.include_router(n.router)
        self.client = TestClient(self.api)
        self.operator, self.viewer = uuid4(), uuid4()
        self.enterContext(patch.object(n.settings,'auth_allowed_subs',f'{self.operator},{self.viewer}'))
        self.enterContext(patch.object(n.settings,'operations_allowed_subs',str(self.operator)))
        self.command=self.enterContext(patch.object(n,'call',return_value={'ok':True}))
        self.origin={'Origin':'https://office.mercantec.tech'}
        self.payload=dict(action='preview',mac='02:00:00:00:00:09',ip='192.0.2.152', description='Printer')

    def test_anonymous(self):
        self.assertEqual(self.client.get('/network/manage').status_code,401)
        self.assertEqual(self.client.post('/network/manage',json=self.payload,headers=self.origin).status_code,401)
        self.command.assert_not_called()

    def test_viewer(self):
        self.api.dependency_overrides[n.require_owner]=lambda:self.viewer
        self.assertEqual(self.client.get('/network/manage').status_code,200)
        self.assertEqual(self.client.post('/network/manage',json=self.payload,headers=self.origin).status_code,403)
        self.command.assert_called_once()

    def test_history(self):
        self.api.dependency_overrides[n.require_owner]=lambda:self.viewer
        query=dict(mac=self.payload['mac'],period='1h')
        self.assertEqual(self.client.post('/network/history',json=query).status_code,200)
        self.command.assert_called_once_with(self.viewer,dict(action='history',**query))
        self.assertEqual(self.client.post('/network/history',json=dict(query,period='1y')).status_code,422)

    def test_extended_operations(self):
        for actor, expected in ((self.viewer,403),(self.operator,200)):
            self.api.dependency_overrides[n.require_owner]=lambda:actor
            self.assertEqual(self.client.get('/network/health').status_code,200)
            for payload in [
                dict(action="policy_preview",mac=self.payload["mac"],kind="pause",enable=True),
                dict(action="policy_apply",confirm=True,token='x'*43),
                dict(action="discord_on",url="fixture"),
                dict(action="discord_off"),dict(action="auto_off"),dict(action="test")
            ]:
                self.assertEqual(self.client.post('/network/manage',json=payload,headers=self.origin).status_code,expected)
        self.assertEqual(self.client.post('/network/manage',json=dict(action='policy_apply',confirm=False,
                         token='x'*43),headers=self.origin).status_code,409)

    def test_operator(self):
        self.api.dependency_overrides[n.require_owner]=lambda:self.operator
        for data,headers,expected in [(self.payload,{},403),({**self.payload,'extra':True},self.origin,422),
                (dict(action='apply',token='x'*43,confirm=False),self.origin,409),
                (dict(action='apply',token='x'*43,confirm='yes'),self.origin,422),
                (self.payload,self.origin,200)]:
            self.assertEqual(self.client.post('/network/manage',json=data,headers=headers).status_code,expected)
        self.command.assert_called_once_with(self.operator,self.payload)


if __name__=='__main__':
    unittest.main()
