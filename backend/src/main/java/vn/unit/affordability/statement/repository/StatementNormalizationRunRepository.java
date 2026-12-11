package vn.unit.affordability.statement.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.statement.model.StatementNormalizationRun;

import java.util.List;

@Repository
public interface StatementNormalizationRunRepository extends JpaRepository<StatementNormalizationRun, String> {

    List<StatementNormalizationRun> findByDossierIdOrderByCreatedAtDesc(String dossierId);
}
