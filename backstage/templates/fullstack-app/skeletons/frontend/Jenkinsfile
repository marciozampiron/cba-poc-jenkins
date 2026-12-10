// A esteira so fala Makefile: registry, tag e namespace sao resolvidos la.
pipeline {
  agent any
  options { timestamps(); disableConcurrentBuilds() }
  stages {
    stage('Scan') {
      // O cache do banco do trivy e compartilhado entre builds; dois scans
      // simultaneos baixando/abrindo o banco derrubam o trivy (SIGBUS).
      steps { sh 'mkdir -p "$HOME/.cache" && flock "$HOME/.cache/trivy.lock" make scan' }
    }
    stage('Install') { steps { sh 'make install' } }
    stage('Test')    { steps { sh 'make test' } }
    stage('Build')   { steps { sh 'make build' } }
    stage('Image') {
      when { branch 'main' }
      steps { sh 'make image' }
    }
    stage('Push') {
      // Sem registry configurado no Jenkins nao ha para onde publicar.
      when { allOf { branch 'main'; expression { env.IMAGE_REGISTRY != null && env.IMAGE_REGISTRY.trim() != '' } } }
      steps { sh 'make push' }
    }
    stage('Release') {
      // GitOps: a esteira nao faz deploy. Grava esta versao no ambiente dev do
      // repo GitOps e o Argo CD aplica. Sem GITOPS_REPO (compose) nao ha entrega.
      when { allOf { branch 'main'; expression { env.GITOPS_REPO?.trim() && env.IMAGE_REGISTRY?.trim() } } }
      steps {
        withCredentials([usernamePassword(credentialsId: 'github-pat', usernameVariable: 'GIT_USERNAME', passwordVariable: 'GIT_PASSWORD')]) {
          sh 'make release'
        }
      }
    }
  }
  post { always { deleteDir() } }
}
