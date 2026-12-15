package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.PayrollRecord;

import java.util.List;

@Repository
public interface PayrollRecordRepository extends JpaRepository<PayrollRecord, String> {

    List<PayrollRecord> findByDossierIdOrderByPayPeriodAscCreatedAtAsc(String dossierId);

    List<PayrollRecord> findByDossierIdAndPayPeriodOrderByCreatedAtAsc(String dossierId, String payPeriod);
}
