import { Container } from'@mohamy/shared-ui';

import ProcessServerPapersList from'./ProcessServerPapersList';

const ProcessServerPapersPage = () => {
	return (
	<section className="process-server-papers-page office-reference-frame office-reference-tabs">
	<Container>
	<ProcessServerPapersList />
	</Container>
	</section>
	);
};

export default ProcessServerPapersPage;
