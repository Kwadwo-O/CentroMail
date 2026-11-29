"""Microsoft Graph mail with account-bound IDs and validated page links."""
import base64
from datetime import datetime
from urllib.parse import urlparse, quote
import requests

BASE='https://graph.microsoft.com/v1.0'
FOLDERS={'inbox':'inbox','sent':'sentitems','drafts':'drafts','trash':'deleteditems','spam':'junkemail','archive':'archive'}
PROMOTION_SCAN_LIMIT = 500


def request(token,method,path,params=None,payload=None):
    response=requests.request(method,BASE+path,headers={'Authorization':'Bearer '+token,'Prefer':'IdType="ImmutableId"'},params=params,json=payload,timeout=(5,20),allow_redirects=False)
    if 300 <= response.status_code < 400: raise RuntimeError('Microsoft returned an unexpected redirect.')
    response.raise_for_status()
    return response.json() if response.content else {}


def is_promotional(item, inbox_id=None):
    headers = item.get('internetMessageHeaders', [])
    if not isinstance(headers, list):
        headers = []
    values = {
        header.get('name', '').lower(): str(header.get('value', '')).strip().lower()
        for header in headers
        if isinstance(header, dict) and isinstance(header.get('name'), str)
    }
    precedence = values.get('precedence', '')
    promotional_headers = any(values.get(name) for name in ('list-unsubscribe', 'list-id'))
    promotional_precedence = any(value in {'bulk', 'list'} for value in precedence.split())
    flag = item.get('flag')
    flagged = isinstance(flag, dict) and flag.get('flagStatus') == 'flagged'
    high_importance = item.get('importance') == 'high'
    wrong_folder = inbox_id is not None and item.get('parentFolderId') != inbox_id
    return (promotional_headers or promotional_precedence) and not (flagged or high_importance or wrong_folder)


def scan_promotions(token, config, max_messages=PROMOTION_SCAN_LIMIT):
    if isinstance(max_messages, bool) or not isinstance(max_messages, int) or max_messages < 0:
        raise ValueError('max_messages must be a non-negative integer')
    if max_messages == 0:
        return []
    max_messages = min(max_messages, PROMOTION_SCAN_LIMIT)

    path = '/me/mailFolders/inbox/messages'
    params = {
        '$top': min(100, max_messages),
        '$select': 'id,receivedDateTime,internetMessageHeaders,flag,importance',
        '$orderby': 'receivedDateTime desc',
    }
    visited = set()
    identifiers = []
    scanned = 0
    inbox_url_path = '/v1.0/me/mailFolders/inbox/messages'
    while path and scanned < max_messages:
        if path in visited:
            raise ValueError('Repeated Outlook promotional scan page.')
        visited.add(path)
        data = request(token, 'GET', path, params=params)
        params = None
        messages = data.get('value', [])
        if not isinstance(messages, list):
            raise ValueError('Outlook returned an invalid message list.')
        for item in messages:
            if scanned >= max_messages:
                break
            scanned += 1
            if isinstance(item, dict) and isinstance(item.get('id'), str) and is_promotional(item):
                identifiers.append(message_id(config, item['id']))

        next_url = data.get('@odata.nextLink')
        if not next_url or scanned >= max_messages:
            break
        parsed = urlparse(next_url)
        if (parsed.scheme != 'https' or parsed.netloc != 'graph.microsoft.com'
                or parsed.path != inbox_url_path or parsed.fragment or not parsed.query):
            raise ValueError('Invalid Outlook promotional scan page.')
        path = parsed.path[len('/v1.0'):] + '?' + parsed.query

    return identifiers


def promotion_folder_id(token):
    folder = request(token, 'GET', '/me/mailFolders/inbox', params={'$select': 'id'})
    folder_id = folder.get('id')
    if not isinstance(folder_id, str) or not folder_id:
        raise ValueError('Outlook returned an invalid Inbox.')
    return folder_id


def promotion_detail(token, config, identifier):
    encoded_id = raw_id(config, identifier)
    item = request(
        token,
        'GET',
        '/me/messages/' + encoded_id,
        params={'$select': 'id,from,subject,bodyPreview,receivedDateTime,flag,importance,parentFolderId,internetMessageHeaders'},
    )
    if not isinstance(item, dict) or not isinstance(item.get('id'), str):
        raise ValueError('Outlook returned an invalid message.')
    return item


def encode(value):
    return base64.urlsafe_b64encode(value.encode()).decode().rstrip('=')


def decode(value):
    try: return base64.b64decode(value+'='*(-len(value)%4),altchars=b'-_',validate=True).decode()
    except (ValueError,UnicodeError): raise ValueError('Invalid Microsoft mail identifier.') from None


def message_id(config,raw_id): return 'ms-'+config['account_id']+'-'+encode(raw_id)


def raw_id(config,identifier):
    prefix='ms-'+config['account_id']+'-'
    if not identifier.startswith(prefix): raise ValueError('This email belongs to a different account.')
    return quote(decode(identifier[len(prefix):]),safe='')


def metadata(config,item,folder):
    sender=(item.get('from') or {}).get('emailAddress') or {}
    value=item.get('receivedDateTime','')
    try: timestamp=int(datetime.fromisoformat(value.replace('Z','+00:00')).timestamp()*1000)
    except ValueError: timestamp=0
    labels=[]
    if not item.get('isRead',True): labels.append('UNREAD')
    if (item.get('flag') or {}).get('flagStatus')=='flagged': labels.append('STARRED')
    if folder=='inbox':labels.append('INBOX')
    if folder=='sent':labels.append('SENT')
    if folder=='drafts':labels.append('DRAFT')
    if folder=='trash':labels.append('TRASH')
    if folder=='spam':labels.append('SPAM')
    return {'id':message_id(config,item['id']),'threadId':item.get('conversationId',''),'labelIds':labels,'internalDate':str(timestamp),'snippet':item.get('bodyPreview',''),
        'payload':{'headers':[{'name':'From','value':f"{sender.get('name','')} <{sender.get('address','')}>"}, {'name':'Subject','value':item.get('subject','')}, {'name':'Date','value':datetime.fromtimestamp(timestamp/1000).astimezone().strftime('%a, %d %b %Y %H:%M:%S %z') if timestamp else ''},
            {'name':'Reply-To','value':', '.join(entry['emailAddress']['address'] for entry in item.get('replyTo',[]))},
            {'name':'To','value':', '.join(entry['emailAddress']['address'] for entry in item.get('toRecipients',[]))},
            {'name':'Message-ID','value':item.get('internetMessageId','')}]}}


def list_messages(token,config,folder,query='',cursor=''):
    path='/me/messages' if folder in {'all','starred'} else '/me/mailFolders/'+FOLDERS[folder]+'/messages'
    params={'$top':25,'$select':'id,from,subject,bodyPreview,receivedDateTime,isRead,flag,replyTo,toRecipients,conversationId,internetMessageId'}
    if query: params['$search']='"'+query.replace('\\','\\\\').replace('"','\\"')+'"'
    else: params['$orderby']='receivedDateTime desc'
    if folder=='starred' and not query:
        # Graph requires ordered properties to appear first in filtered queries.
        params['$filter']="receivedDateTime ge 1900-01-01T00:00:00Z and flag/flagStatus eq 'flagged'"
    if cursor:
        parsed=urlparse(decode(cursor))
        if parsed.scheme!='https' or parsed.netloc!='graph.microsoft.com' or parsed.path != '/v1.0'+path or parsed.fragment:
            raise ValueError('Invalid Microsoft mail page.')
        path+='?'+parsed.query;params=None
    data=request(token,'GET',path,params=params)
    items=data.get('value',[])
    if folder=='starred' and query:items=[item for item in items if (item.get('flag') or {}).get('flagStatus')=='flagged']
    return [metadata(config,item,folder) for item in items],encode(data['@odata.nextLink']) if data.get('@odata.nextLink') else None,data.get('@odata.count')


def read_message(token,config,identifier,folder):
    item=request(token,'GET','/me/messages/'+raw_id(config,identifier))
    data=metadata(config,item,folder)
    body=item.get('body') or {}
    data['payload'].update(mimeType='text/html' if body.get('contentType','').lower()=='html' else 'text/plain',body={'data':base64.urlsafe_b64encode(body.get('content','').encode()).decode()})
    return data


def conversation_messages(token, config, identifier, conversation_id=None):
    if not conversation_id:
        item = request(token, 'GET', '/me/messages/'+raw_id(config, identifier), params={'$select':'conversationId'})
        conversation_id = item.get('conversationId')
    if not conversation_id: return []
    path = '/me/messages'
    params = {'$top':100, '$filter':"conversationId eq '"+conversation_id.replace("'", "''")+"'",
        '$select':'id,from,subject,bodyPreview,receivedDateTime,isRead,flag,replyTo,toRecipients,conversationId,internetMessageId'}
    messages, visited = [], set()
    while path:
        if path in visited: raise ValueError('Repeated Microsoft conversation page.')
        visited.add(path)
        data = request(token, 'GET', path, params=params)
        for item in data.get('value', []):
            if item.get('conversationId') != conversation_id: raise ValueError('Invalid Microsoft conversation message.')
            sender = ((item.get('from') or {}).get('emailAddress') or {}).get('address','')
            messages.append(metadata(config, item, 'sent' if sender.lower()==config['email'].lower() else 'all'))
        next_url = data.get('@odata.nextLink')
        if not next_url: break
        parsed = urlparse(next_url)
        if parsed.scheme!='https' or parsed.netloc!='graph.microsoft.com' or parsed.path!='/v1.0/me/messages' or parsed.fragment:
            raise ValueError('Invalid Microsoft conversation page.')
        path='/me/messages?'+parsed.query; params=None
    return messages


def change_messages(token,config,ids,action):
    paths=['/me/messages/'+raw_id(config,identifier) for identifier in ids]
    for path in paths:
        if action in {'read','unread'}:request(token,'PATCH',path,payload={'isRead':action=='read'})
        elif action in {'star','unstar'}:request(token,'PATCH',path,payload={'flag':{'flagStatus':'flagged' if action=='star' else 'notFlagged'}})
        else:request(token,'POST',path+'/move',payload={'destinationId':{'archive':'archive','trash':'deleteditems','restore':'inbox'}[action]})


def send_message(token,recipient,subject,body):
    request(token,'POST','/me/sendMail',payload={'message':{'subject':subject,'body':{'contentType':'Text','content':body},'toRecipients':[{'emailAddress':{'address':recipient}}]},'saveToSentItems':True})


def reply_message(token,config,identifier,recipient,subject,body):
    request(token,'POST','/me/messages/'+raw_id(config,identifier)+'/reply',payload={'message':{'subject':subject,'body':{'contentType':'Text','content':body},'toRecipients':[{'emailAddress':{'address':recipient}}]}})
