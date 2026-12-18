package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.DebtRecord;

import java.util.List;
import java.util.Optional;

@Repository
public interface DebtRecordRepository extends JpaRepository<DebtRecord, String> {

    List<DebtRecord> findByDossierIdOrderByCreatedAtAsc(String dossierId);

    Optional<DebtRecord> findByIdAndDossierId(String id, String dossierId);

    Optional<DebtRecord> findByIdempotencyKey(String idempotencyKey);
}
