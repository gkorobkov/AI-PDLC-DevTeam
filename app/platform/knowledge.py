import hashlib
from pathlib import Path

from langchain_core.documents import Document
from langchain_postgres import PGVector
from langchain_text_splitters import RecursiveCharacterTextSplitter


class Knowledge:
    def __init__(self, connection, provider, settings):
        identity = f'{provider.mode}:{settings.platform_embedding_model}:{settings.platform_embedding_dimension}'
        self.store = PGVector(embeddings=provider.embeddings(), connection=connection,
                              collection_name='pdlc_' + hashlib.sha256(identity.encode()).hexdigest()[:12], use_jsonb=True)
        self.path = Path(settings.knowledge_path)
        self.provider = provider

    def ingest(self):
        documents = [Document(page_content=p.read_text(encoding='utf-8'), metadata={'source': p.name})
                     for p in sorted(self.path.glob('*.md'))]
        documents = [doc for doc in documents if '> To be populated' not in doc.page_content]
        if not documents:
            raise ValueError('No Markdown knowledge documents found')
        chunks = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=150).split_documents(documents)
        ids = [hashlib.sha256((doc.metadata['source'] + ':' + str(i)).encode()).hexdigest() for i, doc in enumerate(chunks)]
        # Prepare embeddings before replacing this runtime's owned collection.
        # Startup has no active readers; rebuild removes deleted/shortened chunks.
        texts = [doc.page_content for doc in chunks]
        vectors = self.provider.embeddings().embed_documents(texts)
        self.store.delete_collection()
        self.store.create_collection()
        self.store.add_embeddings(texts=texts, embeddings=vectors,
                                  metadatas=[doc.metadata for doc in chunks], ids=ids)
        return len(chunks)

    def search(self, query):
        return self.store.similarity_search(query, k=4)

    def ask(self, question):
        docs = self.search(question)
        if not docs:
            return {'answer': 'No indexed knowledge is available.', 'sources': []}
        return {'answer': self.provider.answer(question, docs),
                'sources': sorted({doc.metadata['source'] for doc in docs})}
